import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthLayout from '../components/AuthLayout.jsx';

export default function Deleted() {
  const nav = useNavigate();
  const { logout } = useAuth();
  const gone = useLocation().state?.gone === true;
  // Signing out earlier would send the profile page to sign-in before this one opens.
  useEffect(() => { if (gone) logout(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <AuthLayout title="Your account is deleted" onSubmit={(event) => { event.preventDefault(); nav('/register'); }}>
      <p className="auth-lead" role="status">Your walks, land, points and email are gone. Thanks for walking with us.</p>
      <p className="auth-lead small">You can start fresh any time, even with the same email.</p>
      <button>Create a new account</button>
      <div className="auth-switch"><Link to="/login">Back to sign in</Link></div>
    </AuthLayout>
  );
}
