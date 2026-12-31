// Shared by Sign in and Create account: what the game is about, next to the form.
export default function AuthLayout({ title, onSubmit, children }) {
  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="auth-brand"><img src="/icons/icon-192.png" alt="" width="64" height="64" />FitTerritory</div>
        <svg viewBox="0 0 320 180" aria-hidden="true" className="auth-art">
          <path className="street" d="M-10 52 330 20M-10 128l340-32M58-10l26 200M168-10l22 200M268-10l14 200" />
          <path className="ground rival" d="m196 40 66-8 8 52-66 8Z" />
          <path className="ground mine" d="m76 62 92-12 14 72-94 10Z" />
          <path className="route" d="m76 62 92-12 14 72-94 10" />
          <circle className="start" cx="76" cy="62" r="8" /><circle className="end" cx="88" cy="132" r="8" />
        </svg>
        <p>Walk your streets.<br />Claim the ground.</p>
      </div>
      <form className="auth-form stack" onSubmit={onSubmit}>
        <h1 className="title">{title}</h1>
        {children}
      </form>
    </div>
  );
}
