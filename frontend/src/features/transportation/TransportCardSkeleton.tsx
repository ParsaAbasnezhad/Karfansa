export function TransportCardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="tx-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="tx-card tx-card-skeleton" key={index}>
          <div className="tx-card-identity">
            <span className="tx-skel tx-skel-logo" />
            <span className="tx-skel-copy">
              <span className="tx-skel tx-skel-line is-title" />
              <span className="tx-skel tx-skel-line is-short" />
            </span>
          </div>
          <span className="tx-skel tx-skel-visual" />
          <div className="tx-card-body">
            <span className="tx-skel tx-skel-line is-short" />
            <span className="tx-skel tx-skel-line" />
            <span className="tx-skel tx-skel-line is-medium" />
          </div>
          <div className="tx-card-foot">
            <span className="tx-skel tx-skel-line is-action" />
          </div>
        </div>
      ))}
    </div>
  )
}
