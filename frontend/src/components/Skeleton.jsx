// Grey shapes where content will appear, so the page does not jump when it arrives.
export function SkeletonRows({ count = 3, label = 'Loading...' }) {
  return (
    <div className="skeleton-rows" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton-row" aria-hidden="true">
        <i className="skeleton" /><span><i className="skeleton" /><i className="skeleton" /></span>
      </div>)}
    </div>
  );
}

export function SkeletonBlock({ height, label = 'Loading...' }) {
  return <div className="skeleton skeleton-block" role="status" style={{ height }}><span className="sr-only">{label}</span></div>;
}
