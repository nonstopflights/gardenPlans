/** A screen that isn't built yet. */
export function Placeholder({ title }: { title: string }) {
  return (
    <section className="card pad" aria-label={title}>
      <h2>{title}</h2>
      <p className="muted">This screen isn't built yet.</p>
    </section>
  )
}
