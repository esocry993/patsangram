// Plays TDLib for the simulator: it reads a scene with invented people and answers from it.
// There is no Telegram, no network and no account behind it, and it is never a part of a
// program that is given to anybody. The scene is made by scene.mjs, one line is
//   <name>\t<json>            the answer to a request, "$X" is replaced with its @extra
//   <name>:<chat>\t<json>     the same for one chat, for the first page of its history
//   start\t<json>             what is told at the start, in this order
//   <name>#<file>\t<json>     the same for one file
//   <name>!<chat>\t<json>     what is told right after this request
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static char *queue[4096], *lines[4096], *shown;
static int first, last, count;
static FILE *journal;

static void say(const char *json, const char *extra) {
  const char *files = getenv("SCENE_FILES");
  if (!files) files = "";
  size_t room = strlen(json) + strlen(extra) + 1;
  for (const char *p = json; (p = strstr(p, "$FILES")); p += 6) room += strlen(files);
  char *out = malloc(room), *to = out;
  while (*json) {
    if (!strncmp(json, "\"$X\"", 4)) {
      to = stpcpy(to, extra);
      json += 4;
    } else if (!strncmp(json, "$FILES", 6)) {
      to = stpcpy(to, files);
      json += 6;
    } else
      *to++ = *json++;
  }
  *to = 0;
  if ((last + 1) % 4096 != first) {
    queue[last] = out;
    last = (last + 1) % 4096;
  } else
    free(out);
}
static void tell(const char *name) {
  size_t n = strlen(name);
  for (int i = 0; i < count; i++)
    if (!strncmp(lines[i], name, n) && lines[i][n] == '\t') say(lines[i] + n + 1, "null");
}
static const char *line(const char *name) {
  size_t n = strlen(name);
  for (int i = 0; i < count; i++)
    if (!strncmp(lines[i], name, n) && lines[i][n] == '\t') return lines[i] + n + 1;
  return NULL;
}
// The value that begins here: a number, a text or an object without braces in its texts.
static char *value(const char *from) {
  const char *p = from;
  int deep = 0, text = 0;
  for (; *p; p++) {
    if (text) {
      if (*p == '\\' && p[1]) p++;
      else if (*p == '"') text = 0;
    } else if (*p == '"') text = 1;
    else if (*p == '{' || *p == '[') deep++;
    else if (*p == '}' || *p == ']') {
      if (!deep) break;
      deep--;
    } else if (*p == ',' && !deep) break;
  }
  return strndup(from, (size_t)(p - from));
}
static char *field(const char *json, const char *name) {
  char key[64];
  snprintf(key, sizeof key, "\"%s\":", name);
  const char *p = strstr(json, key);
  return p ? value(p + strlen(key)) : strdup("");
}

int td_create_client_id(void) {
  const char *path = getenv("SCENE");
  FILE *f = path ? fopen(path, "r") : NULL;
  char *text = NULL;
  size_t room = 0;
  ssize_t n;
  while (f && count < 4096 && (n = getline(&text, &room, f)) > 0) {
    if (text[n - 1] == '\n') text[n - 1] = 0;
    lines[count++] = strdup(text);
  }
  if (f) fclose(f);
  const char *log = getenv("SCENE_LOG");
  if (log) journal = fopen(log, "w");
  return 1;
}
void td_send(int client, const char *request) {
  (void)client;
  pthread_mutex_lock(&lock);
  static int begun;
  if (!begun++) tell("start");
  if (journal) fprintf(journal, "%s\n", request), fflush(journal);
  char *type = field(request, "@type"), *extra = field(request, "@extra"), *chat = field(request, "chat_id");
  char *from = field(request, "from_message_id"), name[160];
  // An extra may have a type inside, but here it never has.
  size_t n = strlen(type);
  if (n > 2) memmove(type, type + 1, n), type[n - 2] = 0;
  if (!*extra) free(extra), extra = strdup("null");
  const char *answer = NULL;
  if (*chat && (!*from || !strcmp(from, "0"))) {
    snprintf(name, sizeof name, "%.80s:%.40s", type, chat);
    answer = line(name);
  }
  if (!answer) {
    char *id = field(request, "file_id");
    snprintf(name, sizeof name, "%.80s#%.40s", type, id);
    if (*id) answer = line(name);
    free(id);
  }
  if (!answer) answer = line(type);
  if (!answer)
    answer = strncmp(type, "get", 3) && strncmp(type, "search", 6)
                 ? "{\"@type\":\"ok\",\"@extra\":\"$X\"}"
                 : "{\"@type\":\"error\",\"code\":404,\"message\":\"Not in the scene\",\"@extra\":\"$X\"}";
  say(answer, extra);
  snprintf(name, sizeof name, "%.80s!%.40s", type, chat);
  tell(name);
  free(type), free(extra), free(chat), free(from);
  pthread_mutex_unlock(&lock);
}
const char *td_receive(double timeout) {
  for (int i = 0; i < 2; i++) {
    pthread_mutex_lock(&lock);
    char *next = first == last ? NULL : queue[first];
    if (next) first = (first + 1) % 4096;
    pthread_mutex_unlock(&lock);
    if (next) {
      free(shown);
      return shown = next;
    }
    if (!i) usleep((useconds_t)(timeout * 1e6));
  }
  return NULL;
}
const char *td_execute(const char *request) {
  (void)request;
  return "{\"@type\":\"ok\"}";
}
