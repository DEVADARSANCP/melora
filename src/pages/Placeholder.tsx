/**
 * Honest placeholder used during M0/M1. Each page states which milestone
 * delivers it, rather than showing fake controls.
 */
export function Placeholder({ title, milestone, body }: { title: string; milestone: string; body: string }) {
  return (
    <section className="mx-auto max-w-3xl px-6 py-24 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-lavender-300">{milestone}</p>
      <h1 className="mt-4 font-display text-5xl italic text-ivory">{title}</h1>
      <p className="mt-6 text-ivory-muted">{body}</p>
    </section>
  );
}
