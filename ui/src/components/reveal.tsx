// grows open from nothing: the grid row goes from 0fr to 1fr, so no height is measured. closed
// content stays in the page but out of reach (inert). the css is `.reveal` in styles.css
export function Reveal({ open, children, className = '' }: { open: boolean; children: React.ReactNode; className?: string }) {
  return (
    <div className={`reveal ${open ? 'open' : ''} ${className}`} inert={!open || undefined}>
      <div className="reveal-inner">{children}</div>
    </div>
  )
}
