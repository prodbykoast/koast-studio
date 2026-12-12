/* Film grain. Home keeps the full strength; inner pages pass soft for a lighter pass of the same pattern. */
export default function Grain({ soft = false }: { soft?: boolean }) {
  return (
    <div className="grain-wrap" aria-hidden="true">
      <div className={soft ? 'grain grain--soft' : 'grain'} />
    </div>
  )
}
