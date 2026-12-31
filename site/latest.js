// The latest stable release. Used when the site is built and again when it is opened.
export async function latest(token) {
  try {
    const answer = await fetch(
      "https://api.github.com/repos/esocry993/patsangram/releases/latest",
      {
        headers: {
          Accept: "application/vnd.github+json",
          ...(token && { Authorization: "Bearer " + token }),
        },
      },
    )
    if (!answer.ok) return null
    return read(await answer.json())
  } catch {
    return null
  }
}

export function read(release) {
  const setup = release.assets?.find((x) =>
    /^Potsangram-Setup-[\d.]+-x64\.exe$/.test(x.name),
  )
  const version = /\d+(\.\d+)+/.exec(release.name || release.tag_name)?.[0]
  if (
    !setup ||
    !version ||
    !setup.browser_download_url.startsWith(
      "https://github.com/esocry993/patsangram/",
    )
  )
    return null
  return {
    version,
    setup: setup.browser_download_url,
    about: `Версия ${version}, ${Math.round(setup.size / 1048576)} МБ, для Windows 11`,
  }
}
