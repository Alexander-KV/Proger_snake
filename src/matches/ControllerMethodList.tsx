import { controllerLabels, type ControllerType } from './controllerTypes'

const controllerIconPaths = {
  python: 'm7 8-4 4 4 4m10-8 4 4-4 4m-3-10-4 12',
  neural:
    'M12 5a3 3 0 0 0-5.8-1 4 4 0 0 0-2.7 6.7 4 4 0 0 0 2.4 6.8A3.1 3.1 0 0 0 12 18V5Zm0 0a3 3 0 0 1 5.8-1 4 4 0 0 1 2.7 6.7 4 4 0 0 1-2.4 6.8A3.1 3.1 0 0 1 12 18M6.2 4A4 4 0 0 0 8 8m9.8-4A4 4 0 0 1 16 8m-8 4a3 3 0 0 0-2.1 5.5m10.1-5.5a3 3 0 0 1 2.1 5.5',
  blocks: 'M3 9h6v6H3zm0 6h6v6H3zm6 0h6v6H9zm5-12h6v6h-6z',
}

function ControllerIcon({ kind }: { kind: ControllerType }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={controllerIconPaths[kind]} />
    </svg>
  )
}

export default function ControllerMethodList({
  methods,
  className,
}: {
  methods: readonly ControllerType[]
  className: string
}) {
  return (
    <ul className={`match-controller-methods ${className}`} role="list">
      {methods.map((kind) => (
        <li key={kind}>
          <ControllerIcon kind={kind} />
          {controllerLabels[kind]}
        </li>
      ))}
    </ul>
  )
}
