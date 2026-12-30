import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { brandPhoto, sampleTablePhotoAlt } from '../brand-photography.ts';
import { api, ApiError, staffSessionEnded } from './api.ts';
import type { Output } from './api.ts';
import {
  Field,
  form,
  Panel,
  TaskStatus,
  useTask,
  value,
  Workspace,
} from './ui.tsx';
import type { AppSurface } from './ui.tsx';
import { Eye, EyeOff } from 'lucide-react';
import './public-auth.css';
import qrcode from 'qrcode-generator';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

type Session = Output<'verifyMfa'>;
type Challenge = Extract<Output<'login'>, { challenge: string }>;

function AuthenticatorSetup({ uri }: { uri: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(uri);
  qr.make();
  return (
    <div className="authenticator-setup">
      <p>Scan with your authenticator, then enter the six-digit code.</p>
      <img
        src={qr.createDataURL(4, 16)}
        alt="Authenticator enrollment QR code"
        width={170}
        height={170}
      />
      <details>
        <summary>Use a setup key instead</summary>
        <output className="live-secret">{uri}</output>
      </details>
    </div>
  );
}
function Password({
  label = 'Password',
  newPassword = false,
}: {
  label?: string;
  newPassword?: boolean;
}) {
  const [visible, show] = useState(false);
  return (
    <div className="live-password">
      <Field
        label={label}
        name="password"
        autoComplete={newPassword ? 'new-password' : 'current-password'}
        required
        minLength={newPassword ? 15 : undefined}
        maxLength={128}
        type={visible ? 'text' : 'password'}
      />
      <button
        type="button"
        aria-pressed={visible}
        aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => show(!visible)}
      >
        {visible ? (
          <EyeOff size={17} aria-hidden="true" />
        ) : (
          <Eye size={17} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export type AccountTools = {
  recovery: () => void;
  signOut: () => void;
  busy: boolean;
};

export function AccountActions({ tools }: { tools: AccountTools }) {
  return (
    <div className="v2-account-actions">
      <button type="button" onClick={tools.recovery}>
        Recovery options
      </button>
      <button type="button" disabled={tools.busy} onClick={tools.signOut}>
        Sign out
      </button>
    </div>
  );
}

export function Auth({
  surface,
  children,
  inlineTools = false,
}: {
  inlineTools?: boolean;
  surface: Exclude<AppSurface, 'customer'>;
  children: (token: string, tools: AccountTools) => ReactNode;
}) {
  const params = new URLSearchParams(window.location.search);
  const authMode = params.get('auth');
  const [inviteToken] = useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? '',
  );
  const [screen, setScreen] = useState<
    'login' | 'invite' | 'recover' | 'recovery-code'
  >(() =>
    authMode === 'invite' && surface !== 'founder'
      ? 'invite'
      : authMode === 'recover'
        ? 'recover'
        : 'login',
  );
  useEffect(() => {
    if (inviteToken)
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
  }, [inviteToken]);
  const [challenge, setChallenge] = useState<Challenge>();
  const [setupUri, setSetupUri] = useState('');
  const [session, setSession] = useState<Session>();
  const [event, setEvent] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [passkeys, setPasskeys] = useState(false);
  const task = useTask();
  const needsFounder = surface === 'founder';
  useEffect(() => {
    if (!needsFounder || !window.PublicKeyCredential) return;
    const controller = new AbortController();
    void api('capabilities', { signal: controller.signal })
      .then(({ capabilities }) => {
        if (!controller.signal.aborted)
          setPasskeys(capabilities.founderPasskeyBegin === 'implemented');
      })
      .catch(() => {});
    return () => controller.abort();
  }, [needsFounder]);
  const expiry = session?.expiresAt ?? challenge?.expiresAt;
  useEffect(() => {
    if (!expiry) return;
    function expire() {
      setSession(undefined);
      setChallenge(undefined);
      setSetupUri('');
      setRecoveryCode('');
      setScreen('login');
      setEvent('Your session expired. Sign in again to continue.');
    }
    const timeout = window.setTimeout(
      expire,
      Math.max(0, new Date(expiry).getTime() - Date.now()),
    );
    window.addEventListener(staffSessionEnded, expire);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener(staffSessionEnded, expire);
    };
  }, [expiry]);

  function authenticated(next: Session) {
    if ((next.kind === 'founder') !== needsFounder) {
      void api('logout', { token: next.accessToken }).catch(() => undefined);
      throw new ApiError(
        'FORBIDDEN',
        needsFounder
          ? 'A founder account is required.'
          : 'A restaurant staff account is required.',
      );
    }
    setChallenge(undefined);
    setSetupUri('');
    setSession(next);
    setScreen('login');
    setEvent('');
  }

  function resetChallenge() {
    setChallenge(undefined);
    setSetupUri('');
    setScreen('login');
  }

  if (session) {
    const tools: AccountTools = {
      busy: task.busy,
      recovery: () => {
        setRecoveryCode('');
        setScreen(screen === 'recovery-code' ? 'login' : 'recovery-code');
      },
      signOut: () =>
        void task.run(async () => {
          try {
            await api('logout', { token: session.accessToken });
            setEvent('Signed out.');
          } catch (error) {
            setEvent(
              'Local session closed. Contact your administrator if you need to revoke the server session.',
            );
            throw error;
          } finally {
            setSession(undefined);
            setScreen('login');
            setRecoveryCode('');
          }
        }),
    };
    return (
      <Workspace
        surface={surface}
        utilities={
          (!inlineTools || screen === 'recovery-code') && (
            <div className="live-actions">
              <button type="button" onClick={tools.recovery}>
                Recovery options
              </button>
              <button
                type="button"
                disabled={tools.busy}
                onClick={tools.signOut}
              >
                Sign out
              </button>
            </div>
          )
        }
      >
        {screen === 'recovery-code' ? (
          <>
            <Panel
              title="Create a recovery code"
              intro="Store the returned code securely offline. Creating a new code replaces the previous one."
            >
              <form
                className="live-form"
                onSubmit={(e) => {
                  const password = value(form(e), 'password');
                  e.currentTarget.reset();
                  void task.run(async () =>
                    setRecoveryCode(
                      (
                        await api('issueRecovery', {
                          token: session.accessToken,
                          body: { password },
                        })
                      ).recoveryCode,
                    ),
                  );
                }}
              >
                <Password label="Confirm password" />
                <button disabled={task.busy}>Create recovery code</button>
              </form>
              <TaskStatus task={task} />
              {recoveryCode && (
                <output className="live-secret">{recoveryCode}</output>
              )}
            </Panel>
            {passkeys && (
              <Panel
                title="Passkeys"
                intro="Use a passkey in place of your password. Your authenticator code is still required."
              >
                <div className="live-actions">
                  <button
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        const account = { token: session.accessToken };
                        const { startRegistration } =
                          await import('@simplewebauthn/browser');
                        const options = await api(
                          'founderPasskeyRegisterBegin',
                          account,
                        );
                        const response = await startRegistration({
                          optionsJSON:
                            options.options as unknown as PublicKeyCredentialCreationOptionsJSON,
                        });
                        await api('founderPasskeyRegisterVerify', {
                          ...account,
                          body: {
                            ticket: options.ticket,
                            response: {
                              ...response,
                              response: { ...response.response },
                            },
                          },
                        });
                        setEvent('Passkey added.');
                      })
                    }
                  >
                    Add a passkey
                  </button>
                </div>
                <details>
                  <summary>Remove all passkeys</summary>
                  <p>
                    This removes all enrolled passkeys and signs out all founder
                    sessions.
                  </p>
                  <button
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        await api('founderPasskeyRevoke', {
                          token: session.accessToken,
                        });
                        setSession(undefined);
                        setScreen('login');
                        setRecoveryCode('');
                        setEvent(
                          'Passkeys removed. Sign in with your password and authenticator.',
                        );
                      })
                    }
                  >
                    Remove passkeys and sign out
                  </button>
                </details>
                {event && <p role="status">{event}</p>}
              </Panel>
            )}
          </>
        ) : (
          children(session.accessToken, tools)
        )}
      </Workspace>
    );
  }

  const waiter =
    surface === 'restaurant-admin' && params.get('role') === 'waiter';
  const [photo, photoAlt]: [Parameters<typeof brandPhoto>[0], string] =
    screen === 'invite'
      ? ['table-code', sampleTablePhotoAlt]
      : surface === 'kitchen'
        ? ['kitchen', 'A cook spooning sauce from a pan at the kitchen pass']
        : waiter
          ? [
              'dining-room',
              'A restaurant dining room with pendant lights and set tables',
            ]
          : [
              'table-plate',
              'Grilled skewers on rice beside a sample DineFlow table card',
            ];
  const loginTitle = needsFounder
    ? 'Founder sign in'
    : surface === 'kitchen'
      ? 'Kitchen sign in'
      : waiter
        ? 'Waiter sign in'
        : 'Restaurant sign in';
  return (
    <Workspace surface={surface} signIn>
      <div className="product-auth brand-auth">
        <div className="brand-auth-form">
          <a href="/" aria-label="DineFlow home">
            <img
              src="/dineflow/logo/dineflow-lockup-light.svg"
              width={160}
              alt="DineFlow"
            />
          </a>
          {event && (
            <p className="live-notice" role="status">
              {event}
            </p>
          )}
          <Panel
            title={
              challenge
                ? challenge.status === 'mfa-enrollment' && !setupUri
                  ? 'Set up authenticator'
                  : 'Verify authenticator'
                : screen === 'invite'
                  ? 'Accept staff invitation'
                  : screen === 'recover'
                    ? 'Recover your account'
                    : loginTitle
            }
          >
            <form
              key={challenge?.status + (setupUri ? ':verify' : '') + screen}
              className="live-form"
              onSubmit={(e) => {
                const data = form(e);
                const password = value(data, 'password');
                e.currentTarget.reset();
                void task.run(async () => {
                  if (challenge) {
                    if (challenge.status === 'mfa-enrollment' && !setupUri) {
                      const result = await api('enrollMfa', {
                        body: {
                          challenge: challenge.challenge,
                          setupCode: value(data, 'setupCode'),
                        },
                      });
                      setSetupUri(result.uri);
                    } else {
                      authenticated(
                        await api('verifyMfa', {
                          body: {
                            challenge: challenge.challenge,
                            code: value(data, 'code'),
                          },
                        }),
                      );
                    }
                    return;
                  }
                  if (screen === 'invite') {
                    await api('acceptInvite', {
                      body: {
                        invitationToken:
                          inviteToken || value(data, 'invitationToken'),
                        password,
                      },
                    });
                    setEvent('Invitation accepted. Sign in with your account.');
                    setScreen('login');
                    return;
                  }
                  const email = value(data, 'email');
                  if (screen === 'recover') {
                    await api('recover', {
                      body: {
                        email,
                        recoveryCode: value(data, 'recoveryCode'),
                        password,
                      },
                    });
                    setEvent('Password changed. Sign in again.');
                    setScreen('login');
                    return;
                  }
                  const result = await api('login', {
                    body: { email, password },
                  });
                  if (result.status === 'authenticated') authenticated(result);
                  else if (needsFounder) setChallenge(result);
                  else
                    throw new ApiError(
                      'FORBIDDEN',
                      'Use Founder administration for this account.',
                    );
                });
              }}
            >
              {challenge ? (
                challenge.status === 'mfa-enrollment' && !setupUri ? (
                  <Field
                    label="Founder setup code"
                    name="setupCode"
                    type="password"
                    autoComplete="off"
                    required
                    minLength={43}
                    maxLength={43}
                  />
                ) : (
                  <>
                    {setupUri && <AuthenticatorSetup uri={setupUri} />}
                    <Field
                      label="Six-digit authenticator code"
                      name="code"
                      required
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                    />
                  </>
                )
              ) : (
                <>
                  {screen === 'invite' ? (
                    inviteToken ? null : (
                      <Field
                        label="Invitation code"
                        name="invitationToken"
                        type="password"
                        required
                        autoComplete="off"
                        minLength={43}
                        maxLength={43}
                      />
                    )
                  ) : (
                    <Field
                      label="Email address"
                      name="email"
                      type="email"
                      required
                      autoComplete="username"
                    />
                  )}
                  {screen === 'recover' && (
                    <Field
                      label="Recovery code"
                      name="recoveryCode"
                      type="password"
                      required
                      autoComplete="off"
                      minLength={43}
                      maxLength={43}
                    />
                  )}
                  <Password
                    label={screen === 'recover' ? 'New password' : 'Password'}
                    newPassword={screen === 'recover' || screen === 'invite'}
                  />
                </>
              )}
              <button className="live-primary" disabled={task.busy}>
                {task.busy
                  ? 'Please wait…'
                  : challenge
                    ? 'Continue'
                    : screen === 'invite'
                      ? 'Accept invitation'
                      : screen === 'recover'
                        ? 'Change password'
                        : 'Sign in'}
              </button>
              {passkeys && !challenge && screen === 'login' && (
                <button
                  type="button"
                  disabled={task.busy}
                  onClick={() =>
                    void task.run(async () => {
                      const { startAuthentication } =
                        await import('@simplewebauthn/browser');
                      const options = await api('founderPasskeyBegin');
                      const response = await startAuthentication({
                        optionsJSON:
                          options.options as unknown as PublicKeyCredentialRequestOptionsJSON,
                      });
                      setChallenge(
                        await api('founderPasskeyVerify', {
                          body: {
                            ticket: options.ticket,
                            response: {
                              ...response,
                              response: { ...response.response },
                            },
                          },
                        }),
                      );
                    })
                  }
                >
                  Sign in with a passkey
                </button>
              )}
            </form>
            <TaskStatus task={task} />
            {screen === 'recover' && (
              <p>
                Enter the recovery code you saved from your account. If you no
                longer have it, ask your administrator for help.
              </p>
            )}
            <div className="live-actions live-auth-nav">
              {challenge || screen !== 'login' ? (
                <button type="button" onClick={resetChallenge}>
                  Back to sign in
                </button>
              ) : (
                <>
                  {!needsFounder && (
                    <button type="button" onClick={() => setScreen('invite')}>
                      Accept invitation
                    </button>
                  )}
                  <button type="button" onClick={() => setScreen('recover')}>
                    Recover account
                  </button>
                </>
              )}
            </div>
          </Panel>
          <a className="brand-auth-back" href="/sign-in">
            Other sign-in options
          </a>
        </div>
        {!needsFounder && (
          <img
            className="brand-auth-image"
            data-photo={photo}
            {...brandPhoto(photo, '(max-width: 860px) 100vw, 50vw')}
            loading={photo === 'kitchen' ? 'lazy' : undefined}
            alt={photoAlt}
          />
        )}
      </div>
    </Workspace>
  );
}
