// /signup — magic link form. Single-page, no framework dependencies.
// Calls /api/auth/magic-link, then shows a "check your email" state.

import { useState } from 'react';
import Head from 'next/head';

export default function SignupPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !/.+@.+\..+/.test(email)) {
      setErrorMsg('Enter a valid email');
      setState('error');
      return;
    }
    setState('sending');
    setErrorMsg('');
    try {
      const res = await fetch('/api/auth/magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not send magic link. Try again.');
        setState('error');
        return;
      }
      setState('sent');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Network error');
      setState('error');
    }
  }

  return (
    <>
      <Head>
        <title>Sign in — Riff</title>
        <meta name="description" content="Sign in to Riff with a magic link." />
      </Head>
      <main style={pageStyle}>
        <div style={cardStyle}>
          <a href="/" style={brandStyle}>
            <span style={dotStyle} />Riff
          </a>

          {state === 'sent' ? (
            <>
              <h1 style={h1Style}>Check your email.</h1>
              <p style={pStyle}>
                We sent a sign-in link to <strong>{email}</strong>. Click it to come back here. The link expires in 1 hour.
              </p>
              <p style={hintStyle}>Don't see it? Check spam, or wait 60 seconds and{' '}
                <button onClick={() => setState('idle')} style={linkButtonStyle}>try again</button>.
              </p>
            </>
          ) : (
            <>
              <h1 style={h1Style}>Sign in to Riff.</h1>
              <p style={pStyle}>
                We use magic links — no password, no setup. Enter your email and we'll send you a one-click sign-in.
              </p>

              <form onSubmit={onSubmit}>
                <label style={labelStyle}>
                  Email
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoFocus
                    placeholder="you@company.com"
                    style={inputStyle}
                    disabled={state === 'sending'}
                  />
                </label>

                {state === 'error' && (
                  <div style={errorStyle}>{errorMsg}</div>
                )}

                <button type="submit" disabled={state === 'sending'} style={buttonStyle}>
                  {state === 'sending' ? 'Sending…' : 'Send magic link'}
                </button>
              </form>

              <p style={smallStyle}>
                By signing in you agree to the <a href="/terms" style={linkStyle}>Terms</a> and{' '}
                <a href="/privacy" style={linkStyle}>Privacy</a>.
              </p>
            </>
          )}
        </div>
      </main>
    </>
  );
}

// Inline styles to avoid pulling in a CSS framework for a single auth page.
const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: '#fafafa',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  padding: '24px',
};
const cardStyle: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #e5e5e7',
  borderRadius: 16,
  padding: 40,
  width: '100%',
  maxWidth: 420,
};
const brandStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  fontWeight: 800,
  fontSize: 22,
  letterSpacing: '-0.03em',
  color: '#0a0a0a',
  textDecoration: 'none',
  marginBottom: 28,
};
const dotStyle: React.CSSProperties = {
  width: 9, height: 9, background: '#0a0a0a', borderRadius: '50%',
};
const h1Style: React.CSSProperties = {
  margin: '0 0 12px', fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em',
};
const pStyle: React.CSSProperties = {
  margin: '0 0 24px', fontSize: 15, color: '#555', lineHeight: 1.55,
};
const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 13, color: '#444', marginBottom: 16,
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', fontSize: 15,
  border: '1px solid #d8d8dc', borderRadius: 8, marginTop: 6,
  fontFamily: 'inherit', background: '#fff',
};
const buttonStyle: React.CSSProperties = {
  width: '100%', padding: '12px', background: '#0a0a0a', color: '#fff',
  border: 'none', borderRadius: 8, fontSize: 15, fontWeight: 600,
  cursor: 'pointer', fontFamily: 'inherit',
};
const errorStyle: React.CSSProperties = {
  background: '#fef2f0', border: '1px solid #f4c4ba', color: '#b8331a',
  padding: '8px 12px', borderRadius: 6, fontSize: 13, marginBottom: 12,
};
const hintStyle: React.CSSProperties = {
  fontSize: 13, color: '#777', marginTop: 16,
};
const smallStyle: React.CSSProperties = {
  fontSize: 12, color: '#999', marginTop: 16, textAlign: 'center',
};
const linkStyle: React.CSSProperties = {
  color: '#0a0a0a',
};
const linkButtonStyle: React.CSSProperties = {
  background: 'none', border: 'none', padding: 0, color: '#0a0a0a',
  textDecoration: 'underline', cursor: 'pointer', font: 'inherit',
};
