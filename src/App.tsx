import { useEffect, useLayoutEffect, useState } from "react"
import { arrived, observe, useAccounts } from "./roster"
import { explained, useAuth } from "./auth"
import { Login } from "./Login"
import { Messenger } from "./Messenger"
import { Splash } from "./Splash"
import { met, Welcome } from "./Welcome"

export function App() {
  const { shown } = useAccounts()
  useEffect(observe, [])
  // Everything below belongs to one account and goes away together with it.
  return shown === null ? <Splash /> : <Account key={shown} />
}

function Account() {
  const { list } = useAccounts()
  const { view, submit } = useAuth()
  const [known, setKnown] = useState(met)
  const { step, busy, network } = view
  const entering = step !== "starting" && step !== "ready"
  useLayoutEffect(() => {
    if (entering) arrived()
  }, [entering])
  if (step === "starting") return <Splash />
  if (step === "ready")
    return (
      <Messenger
        network={network}
        busy={busy}
        logout={() => void submit({ kind: "logout" })}
        authError={explained(view) || undefined}
      />
    )
  if (!known && list.length < 2 && (step === "phone" || step === "setup"))
    return <Welcome done={() => setKnown(true)} />
  return <Login {...{ view, submit }} />
}
