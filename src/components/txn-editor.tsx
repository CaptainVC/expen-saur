import * as React from "react"

import { TransactionForm } from "@/components/transaction-form"
import type { Transaction } from "@/lib/types"

type Editor = { open: (initial?: Partial<Transaction>) => void }

const EditorContext = React.createContext<Editor>({ open: () => {} })

/** One shared add/edit sheet for the whole app, so any list or the floating button can open it. */
export function TxnEditorProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<{ open: boolean; initial?: Partial<Transaction> }>({ open: false })
  const editor = React.useMemo<Editor>(() => ({ open: (initial) => setState({ open: true, initial }) }), [])
  const close = React.useCallback(() => setState((s) => ({ ...s, open: false })), [])
  return (
    <EditorContext.Provider value={editor}>
      {children}
      <TransactionForm open={state.open} initial={state.initial} onClose={close} />
    </EditorContext.Provider>
  )
}

export const useTxnEditor = () => React.useContext(EditorContext)
