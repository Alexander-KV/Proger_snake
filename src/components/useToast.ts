import { createContext, useContext } from 'react'

export type ToastKind = 'success' | 'info' | 'warning' | 'error'
export type ShowToast = (message: string, kind?: ToastKind) => void

export const ToastContext = createContext<ShowToast | null>(null)

export function useToast() {
  const notify = useContext(ToastContext)
  if (!notify) throw new Error('Для уведомлений нужен ToastProvider.')
  return notify
}
