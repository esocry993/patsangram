const assert = require("node:assert/strict")
const row = (p, name) => p.locator(".settings .row", { hasText: name }).first().click()
const click = (p, name) => p.getByRole("button", { name, exact: true }).last().click()
const toggle = (p, name) => p.getByRole("switch", { name }).click()
const sent = (p) => p.evaluate(() => window.calls.filter(c => c.kind === "set"))
const last = async (p) => (await sent(p)).at(-1)
const back = p => click(p, "Назад к настройкам")
const save = p => click(p, "Сохранить")
const recipients = { chat_ids: [2, 88], excluded_chat_ids: [], exclude_selected: true, select_existing_chats: false, select_new_chats: false, select_contacts: true, select_non_contacts: false }
async function open(p, name, data = {}) {
  await p.evaluate(d => {
    window.business = d
    window.got.getBusinessConnectedBot ??= {}
    window.got.getGreetingStickers = []
  }, data)
  await p.getByLabel("Меню").click()
  await click(p, "Настройки")
  await row(p, "Telegram Бизнес")
  if (name) await row(p, name)
}
module.exports = {
  async "business overview and sponsored messages"(p) {
    await open(p)
    await p.locator(".business-coin").waitFor()
    assert.equal(await p.locator(".business-row").count(), 8)
    for (const [theme, width] of [["dark", 1080], ["light", 1080], ["dark", 380]]) {
      await p.setViewportSize({ width, height: 840 })
      await p.evaluate(t => document.documentElement.dataset.theme = t, theme)
      await p.mouse.move(1, 1)
      await p.waitForTimeout(350)
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/business-" + theme + width + ".png" })
      assert.ok(await p.locator(".settings .sheet-body").evaluate(b => b.scrollWidth <= b.clientWidth + 1))
    }
    await toggle(p, "Не скрывать рекламу")
    assert.equal((await last(p)).args.has_sponsored_messages_enabled, true)
  },
  async "business without premium opens Premium"(p) {
    await p.evaluate(() => window.card = { premium: false })
    await open(p, "Адрес")
    await p.locator(".premium-head .big-star").waitFor()
    await back(p)
    await p.locator(".business-coin").waitFor()
  },
  async "business address refusal discard and disable"(p) {
    const location = { address: "Улица, 1", location: { latitude: 50, longitude: 10 } }
    await open(p, "Адрес", { location })
    const field = p.getByLabel("Город, улица, дом")
    await field.fill("Улица, 2")
    await p.evaluate(() => window.refuse = "limit")
    await save(p)
    await p.locator(".business-fields [role=alert]").waitFor()
    assert.equal(await field.inputValue(), "Улица, 2")
    assert.deepEqual((await last(p)).args.location.location, location.location)
    await p.evaluate(() => window.refuse = "")
    await back(p)
    await click(p, "Не сохранять")
    await row(p, "Адрес")
    assert.equal(await field.inputValue(), location.address)
    await toggle(p, "Показывать адрес")
    await save(p)
    assert.equal((await last(p)).args.location, null)
  },
  async "business hours weekdays breaks and all day"(p) {
    await open(p, "Часы работы")
    await toggle(p, "Показывать часы")
    assert.equal(await p.locator(".week .row", {hasText:"09:00"}).count(), 5)
    await row(p, "Понедельник")
    await click(p, "Добавить промежуток")
    await click(p, "Готово")
    await row(p, "Суббота")
    await toggle(p, "Открыто в этот день")
    await toggle(p, "Круглосуточно")
    await click(p, "Готово")
    await save(p)
    const hours = (await last(p)).args.opening_hours.opening_hours
    assert.equal(hours.length, 7)
    assert.equal(hours.at(-1).end_minute, 8640)
  },
  async "business greeting preserves phone recipients and multi message"(p) {
    await p.evaluate(() => Object.assign(window.replies[0], { count: 2, first: {id: 9, editable:true} }))
    await open(p, "Приветствие", { greeting_message_settings: { shortcut_id:1, recipients, inactivity_days:7 } })
    await p.getByLabel("Снова после перерыва").selectOption("21")
    await back(p)
    await save(p)
    const calls = await sent(p)
    assert.deepEqual(calls.map(c=>c.name), ["setBusinessGreetingMessageSettings"])
    assert.deepEqual(calls[0].args.greeting_message_settings.recipients, {"@type":"businessRecipients", ...recipients})
  },
  async "business away custom schedule preserves media"(p) {
    const schedule = {"@type":"businessAwayMessageScheduleCustom",start_date:1900000000,end_date:1900005000}
    await p.evaluate(() => window.replies.push({id:5,name:"away",count:2,text:"Фото",first:{id:3,editable:false}}))
    await open(p,"Автоответ",{away_message_settings:{shortcut_id:5,recipients,schedule,offline_only:false}})
    await toggle(p,"Только когда я не в сети")
    await save(p)
    assert.deepEqual((await last(p)).args.away_message_settings.schedule,schedule)
    assert.equal((await sent(p)).length,1)
  },
  async "business replies edit add and remove one message"(p) {
    await p.evaluate(() => window.got.loadQuickReplyShortcutMessages = [{id:11,text:"Привет",editable:true},{id:12,text:"Фото",editable:false}])
    await open(p,"Быстрые ответы")
    await row(p,"/price")
    await p.getByLabel("Сообщение 1").fill("Новый текст")
    await p.getByLabel("Добавить сообщение").fill("Ещё")
    await p.getByLabel("Убрать сообщение").last().click()
    await save(p)
    await p.waitForFunction(()=>window.calls.some(c=>c.name==="deleteQuickReplyShortcutMessages"))
    assert.deepEqual((await sent(p)).map(c=>c.name),["editQuickReplyMessage","addQuickReplyShortcutMessage","deleteQuickReplyShortcutMessages"])
    assert.deepEqual((await last(p)).args.message_ids,[12])
  },
  async "business links edit copy and confirm removal"(p) {
    await open(p,"Ссылки на чат")
    await row(p,"Заказ")
    await click(p,"Скопировать t.me/m/abc")
    assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),"https://t.me/m/abc")
    await p.getByLabel("Набранный текст").fill("Заказ")
    await save(p)
    assert.equal((await last(p)).name,"editBusinessChatLink")
    await row(p,"Заказ")
    await click(p,"Удалить")
    await click(p,"Отмена")
    await click(p,"Удалить")
    await click(p,"Удалить")
    assert.equal((await last(p)).name,"deleteBusinessChatLink")
  },
  async "business start page preview and save"(p) {
    await open(p,"Начальная страница")
    await toggle(p,"Своя начальная страница")
    await p.getByLabel("Заголовок").fill("Мастерская")
    await p.locator(".business-welcome").getByText("Мастерская").waitFor()
    await save(p)
    assert.equal((await last(p)).args.start_page.title,"Мастерская")
  },
  async "business bot minimal rights and support check"(p) {
    await open(p,"Чат-боты")
    await p.evaluate(()=>window.got.businessBot={id:10,name:"Тест",username:"testbot",allowed:false})
    await p.getByLabel("Имя бота").fill("@testbot")
    await click(p,"Найти бота")
    await p.getByText("Бот не поддерживает Telegram Бизнес.").waitFor()
    await p.evaluate(()=>window.got.businessBot.allowed=true)
    await click(p,"Найти бота")
    await toggle(p,"Переводить звёзды")
    await p.getByLabel("Имя бота").fill("@secondbot")
    await click(p,"Найти бота")
    await click(p,"Подключить")
    assert.deepEqual((await last(p)).args.bot.rights,{"@type":"businessBotRights",can_read_messages:true,can_reply:true})
  },
  async "business profile has local hours and address"(p) {
    await p.evaluate(() => window.business = {
      local_opening_hours: { time_zone_id: "", opening_hours: [{ start_minute: 0, end_minute: 10080 }] },
      location: { address: "Мастерская", location: { latitude: 50, longitude: 10 } }
    })
    await p.getByLabel("Открыть профиль").click()
    await p.getByText("Мастерская", {exact:true}).click()
    assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),"Мастерская")
    await p.getByText("Часы работы · Открыто").click()
    assert.equal(await p.locator(".business-day").count(), 7)
    await p.getByText("Часы работы · Открыто").click()
    assert.equal(await p.locator(".business-day").count(), 0)
    assert.match(await p.getByText("Открыть на карте").getAttribute("href"), /mlat=50&mlon=10/)
  },
  async "business chat link preserves a draft and opens a start page"(p) {
    await p.evaluate(() => {
      window.business = {start_page:{ title:"Магазин",message:"Добро пожаловать",sticker:{file:300,emoji:"🤝"} }}
      window.told = {follow:{kind:"business",chat:2,draft:"Заказ",entities:[]}}
      const text="https://t.me/m/example"
      window.chats[1].push({...window.blank,id:42,text,date:Math.floor(Date.now()/1000),entities:[{"@type":"textEntity",offset:0,length:text.length,type:{"@type":"textEntityTypeUrl"}}]})
      bump()
    })
    const field=p.getByLabel("Сообщение",{exact:true})
    const link=p.locator('.bubble[data-mid="42"] a')
    await link.click()
    await p.locator(".business-welcome").getByText("Магазин").waitFor()
    assert.equal(await field.inputValue(),"Заказ")
    await field.fill("Свой текст")
    await p.evaluate(()=>{state.active=1;bump()})
    await link.click()
    await p.locator(".business-welcome").waitFor()
    assert.equal(await field.inputValue(),"Свой текст")
    await click(p,"Отправить стикер")
    await p.waitForFunction(()=>window.calls.some(c=>c.kind==="sticker"&&c.file===300&&c.chat===2))
  },
  async "business single text edit leaves the rest intact"(p) {
    await p.evaluate(()=>Object.assign(window.replies[0],{count:2,first:{id:9,editable:true,text:window.replies[0].text}}))
    await open(p,"Приветствие",{greeting_message_settings:{shortcut_id:1,recipients,inactivity_days:7}})
    await p.locator(".business-fields textarea").fill("Добрый день")
    await save(p)
    const calls=await sent(p)
    assert.deepEqual(calls.map(c=>c.name),["editQuickReplyMessage"])
    assert.equal(calls[0].args.message_id,9)
  },
  async "business bot disconnect needs confirmation"(p) {
    await p.evaluate(r=>window.got.getBusinessConnectedBot={bot_user_id:10,recipients:r,rights:{can_reply:true}},recipients)
    await open(p,"Чат-боты")
    await click(p,"Отключить бота")
    await click(p,"Отмена")
    assert.equal((await sent(p)).length,0)
    await click(p,"Отключить бота")
    await click(p,"Отключить")
    assert.equal((await last(p)).name,"deleteBusinessConnectedBot")
  },
  async "business narrow settings and sticker picker"(p) {
    await open(p,null,{
      location:{address:"Переулок с длинным названием, корпус 21, офис 35",location:{latitude:50,longitude:10}},
      opening_hours:{time_zone_id:"Europe/Moscow",opening_hours:[{start_minute:540,end_minute:680},{start_minute:780,end_minute:1080}]},
      start_page:{title:"Мастерская",message:"Добро пожаловать",sticker:{file:300,emoji:"🤝"}},
      greeting_message_settings:{shortcut_id:1,recipients,inactivity_days:7}
    })
    await p.setViewportSize({width:380,height:790})
    const shot=async name=>{
      await p.mouse.move(1,1)
      await p.waitForTimeout(120)
      const pane=p.locator("dialog[open]").last()
      assert.ok(await pane.locator(".sheet-body").evaluate(el=>el.scrollWidth<=el.clientWidth+1),name)
      assert.ok(await pane.locator(".part").evaluateAll(plates=>plates.every(el=>el.scrollWidth<=el.clientWidth+1)),name)
      if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+"/narrow-"+name+".png"})
    }
    await shot("business")
    await row(p,"Адрес")
    await shot("address")
    await click(p,"Убрать точку")
    await save(p)
    assert.equal((await last(p)).args.location.location,null)
    await row(p,"Часы работы")
    await shot("hours")
    assert.ok(await p.locator(".week em").first().evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await row(p,"Понедельник")
    await shot("day")
    await click(p,"Отмена")
    await back(p)
    await row(p,"Приветствие")
    await shot("greeting")
    await click(p,"Отдельные чаты · 2")
    await p.getByRole("dialog",{name:"Личные чаты"}).getByText("Иван").click()
    await click(p,"Готово · 1")
    await save(p)
    assert.deepEqual((await last(p)).args.greeting_message_settings.recipients.chat_ids,[88])
    await row(p,"Начальная страница")
    await shot("start")
    await click(p,"Выбрать стикер")
    await p.locator(".business-stickers .band button").first().waitFor()
    await shot("stickers")
    await p.locator(".business-stickers .band button").nth(1).click()
    await p.locator(".business-stickers").waitFor({state:"detached"})
    await save(p)
    assert.equal((await last(p)).args.start_page.sticker["@type"],"inputFileId")
  },
  async "business disabling pages leaves quick messages untouched"(p) {
    await open(p,null,{
      opening_hours:{time_zone_id:"Europe/Moscow",opening_hours:[{start_minute:540,end_minute:1080}]},
      start_page:{title:"Мастерская",message:"Добро пожаловать"},
      greeting_message_settings:{shortcut_id:1,recipients,inactivity_days:7},
      away_message_settings:{shortcut_id:55,recipients,offline_only:true,schedule:{"@type":"businessAwayMessageScheduleAlways"}}
    })
    for (const [name,label,field] of [
      ["Часы работы","Показывать часы","opening_hours"],
      ["Начальная страница","Своя начальная страница","start_page"],
      ["Приветствие","Отправлять приветствие","greeting_message_settings"],
      ["Автоответ","Отправлять автоответ","away_message_settings"]
    ]) {
      await row(p,name)
      await toggle(p,label)
      await save(p)
      assert.equal((await last(p)).args[field],null)
    }
    assert.equal((await sent(p)).length,4)
  },
  async "business quick reply creation rename and deletion"(p) {
    await open(p,"Быстрые ответы")
    await click(p,"Создать ответ")
    await p.getByLabel("Короткое имя").fill("price")
    await p.locator(".business-fields [role=alert]").waitFor()
    await p.getByLabel("Короткое имя").fill("стоимость")
    await p.locator(".business-fields textarea").fill("Добрый день")
    await save(p)
    assert.equal((await last(p)).args.shortcut_name,"стоимость")
    await p.evaluate(()=>window.got.loadQuickReplyShortcutMessages=[{id:13,text:"Список",editable:true}])
    await row(p,"/price")
    await p.getByLabel("Короткое имя").fill("список")
    await save(p)
    assert.equal((await last(p)).name,"setQuickReplyShortcutName")
    await row(p,"/price")
    await click(p,"Удалить")
    await click(p,"Отмена")
    await click(p,"Удалить")
    await click(p,"Удалить")
    assert.equal((await last(p)).name,"deleteQuickReplyShortcut")
  },
  async "business links creation refusal and retry"(p) {
    await open(p,"Ссылки на чат")
    await click(p,"Создать ссылку")
    await p.getByLabel("Набранный текст").fill("Можно записаться?")
    await p.evaluate(()=>window.refuse="limit")
    await save(p)
    await p.locator(".business-fields [role=alert]").waitFor()
    await p.evaluate(()=>window.refuse="")
    await save(p)
    const call=await last(p)
    assert.equal(call.name,"createBusinessChatLink")
    assert.equal(call.args.link_info.text.text,"Можно записаться?")
  },
  async "business slash sends and clears the composer"(p) {
    const field = p.getByLabel("Сообщение",{exact:true})
    await field.fill("/")
    await p.getByRole("option",{name:/price/}).waitFor()
    await p.keyboard.press("Escape")
    await field.fill("")
    await field.fill("/")
    await p.getByRole("option",{name:/price/}).click()
    await p.waitForFunction(()=>window.calls.some(c=>c.name==="sendQuickReplyShortcutMessages"))
    assert.equal((await last(p)).args.shortcut_id,3)
    assert.equal(await field.inputValue(),"")
  }
}
