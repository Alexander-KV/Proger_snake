import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands'
import { python } from '@codemirror/lang-python'
import {
  defaultHighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { useEffect, useId, useRef, type RefObject } from 'react'

export const template = `def decide(state, get_pos):
    return state["направление_змейки"]
`

export function AlgorithmEditor({
  source,
  onChange,
  editorRef,
}: {
  source: string
  onChange: (value: string) => void
  editorRef: RefObject<EditorView | null>
}) {
  const host = useRef<HTMLDivElement>(null)
  const initial = useRef(source)
  const shortcutsId = useId()

  useEffect(() => {
    const instance = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        extensions: [
          python(),
          history(),
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
          lineNumbers(),
          highlightActiveLine(),
          indentOnInput(),
          indentUnit.of('    '),
          syntaxHighlighting(defaultHighlightStyle),
          EditorView.contentAttributes.of({
            'aria-label': 'Код алгоритма Python',
            'aria-describedby': shortcutsId,
            spellcheck: 'false',
          }),
          EditorView.updateListener.of((change) => {
            if (change.docChanged) onChange(change.state.doc.toString())
          }),
        ],
      }),
    })
    editorRef.current = instance
    return () => {
      editorRef.current = null
      instance.destroy()
    }
  }, [editorRef, onChange, shortcutsId])

  useEffect(() => {
    const instance = editorRef.current
    if (instance && instance.state.doc.toString() !== source) {
      instance.dispatch({
        changes: { from: 0, to: instance.state.doc.length, insert: source },
      })
    }
  }, [source, editorRef])

  return (
    <div className="algorithm-editor">
      <p className="algorithm-editor-shortcuts match-muted" id={shortcutsId}>
        <kbd>Tab</kbd> добавляет 4 пробела, <kbd>Shift+Tab</kbd> уменьшает
        отступ. Чтобы выйти из редактора, нажмите <kbd>Esc</kbd>, затем{' '}
        <kbd>Tab</kbd>.
      </p>
      <div ref={host} />
    </div>
  )
}
