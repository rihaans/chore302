// Shown instantly while the next screen loads, so taps never feel ignored.
export default function Loading() {
  return (
    <>
      <main className="page" aria-busy="true" aria-label="Loading">
        <div className="skeleton" style={{ height: 14, width: 90 }} />
        <div className="skeleton" style={{ height: 30, width: 200, marginTop: -8 }} />
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 96 }} />
        <div className="skeleton" style={{ height: 96 }} />
      </main>
      <div className="tabbar" aria-hidden="true">
        <div className="tabbar-inner" style={{ height: 52 }} />
      </div>
    </>
  );
}
