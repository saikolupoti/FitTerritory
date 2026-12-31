// Shared by Sign in and Create account: what the game is about, next to the form.
export default function AuthLayout({ title, onSubmit, children }) {
  return (
    <div className="auth-page">
      <div className="auth-hero">
        <picture>
          <source media="(min-width: 860px)" srcSet="/images/city-wide.webp" />
          <img className="auth-art" src="/images/city-phone.webp" alt="" />
        </picture>
        <div className="auth-brand"><img src="/icons/icon-192.png" alt="" width="44" height="44" />FitTerritory</div>
        <p>Walk your streets.<br />Claim the ground.</p>
      </div>
      <form className="auth-form stack" onSubmit={onSubmit}>
        <h1 className="title">{title}</h1>
        {children}
      </form>
    </div>
  );
}
