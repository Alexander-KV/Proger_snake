import type { AlgorithmSample } from './AlgorithmStatistics'
export default function AlgorithmWarning({
  sample,
  duration,
}: {
  sample?: AlgorithmSample | null
  duration: number
}) {
  const warning = sample?.pending
    ? 'Алгоритм не успел за такт. Змейка продолжает движение.'
    : sample?.error === 'timeout'
      ? 'Время выполнения алгоритма истекло.'
      : sample?.elapsed_ms != null && sample.elapsed_ms >= duration * 0.8
        ? `Медленный алгоритм · ${Math.round(sample.elapsed_ms)} мс при такте ${duration} мс.`
        : ''
  return (
    <div role="status" className="arena-notice">
      {warning}
    </div>
  )
}
