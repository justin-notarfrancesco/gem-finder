import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Dialog({
  title,
  className,
  close,
  children,
}: {
  title: string
  className?: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close()
      }}
    >
      <article>
        <div className="row">
          <h2>{title}</h2>
          <button
            className="icon"
            onClick={() => ref.current!.close()}
            aria-label={'Close ' + title.toLowerCase()}
          >
            <X size={21} />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}
