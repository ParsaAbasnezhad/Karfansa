/**
 * Card skeleton that mirrors the real .tx-card structure so loading
 * states occupy the same space (no layout shift). Purely visual.
 */
export function TransportCardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="tx-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="tx-card tx-card-skeleton" key={index}>
          <div className="tx-card-head">
            <span className="tx-skel tx-skel-mark" />
            <div className="tx-card-titles">
              <span className="tx-skel tx-skel-line is-title" />
              <span className="tx-skel tx-skel-line is-short" />
            </div>
          </div>
          <span className="tx-skel tx-skel-line is-short" />
          <span className="tx-skel tx-skel-line" />
          <span className="tx-skel tx-skel-line is-medium" />
          <div className="tx-card-foot">
            <span className="tx-skel tx-skel-line is-action" />
          </div>
        </div>
      ))}
    </div>
  )
}
