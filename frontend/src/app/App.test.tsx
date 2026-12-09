import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../messages';
import { me, mockApi, renderAt, unauthorized } from '../test/renderApp';

const meAnswers = (response: Response) => mockApi({ '/api/me': response });
const signedIn = () => meAnswers(me());
const signedOut = () => meAnswers(unauthorized());

describe('Login', () => {
  it('sends signed-out users to the login screen', async () => {
    const fetchMock = signedOut();

    const router = renderAt('/');

    expect(
      await screen.findByRole('link', { name: messages.login.continueWithGoogle }),
    ).toHaveAttribute('href', '/api/oauth2/authorization/google');
    expect(router.state.location.pathname).toBe('/login');
    // A 401 means signed out: never retried.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('img', { name: messages.login.duckAlt })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: messages.app.name })).toBeInTheDocument();
  });

  it('tells a blocked account it has no access', async () => {
    signedOut();

    renderAt('/login?error=no-access');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.login.noAccess);
  });

  it('asks to try again after a failed sign-in', async () => {
    signedOut();

    renderAt('/login?error=failed');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.login.failed);
  });

  it('sends a signed-in user who opens Login to Today', async () => {
    signedIn();

    const router = renderAt('/login');

    expect(
      await screen.findByRole('heading', { name: messages.today.greeting('Luca') }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('App shell', () => {
  it('greets the user by first name on Today', async () => {
    signedIn();

    renderAt('/');

    expect(
      await screen.findByRole('heading', { name: messages.today.greeting('Luca') }),
    ).toBeInTheDocument();
  });

  it('has a tab bar with Today, Library, Add, Quizzes and Me', async () => {
    signedIn();
    renderAt('/');
    const nav = await screen.findByRole('navigation', { name: messages.tabs.label });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent || link.getAttribute('aria-label')),
    ).toEqual([
      messages.tabs.today,
      messages.tabs.library,
      messages.tabs.add,
      messages.tabs.quizzes,
      messages.tabs.me,
    ]);

    // Library and Quizzes have their own tests (LibraryPage.test.tsx, QuizPage.test.tsx).
    await userEvent.click(screen.getByRole('link', { name: messages.tabs.quizzes }));
    expect(
      await screen.findByRole('heading', { name: messages.quizzes.title }),
    ).toBeInTheDocument();

    // The add button opens the editor (EditorPage.test.tsx).
    await userEvent.click(screen.getByRole('link', { name: messages.tabs.today }));
    expect(
      await screen.findByRole('heading', { name: messages.today.greeting('Luca') }),
    ).toBeInTheDocument();
    expect(nav).toBeInTheDocument();
  });

  it('marks the current tab', async () => {
    signedIn();

    renderAt('/library');

    const current = await screen.findByRole('link', { name: messages.tabs.library });
    expect(current).toHaveAttribute('aria-current', 'page');
    // Marked by an outlined sunken pill, never yellow: yellow stays with the actions.
    const pill = current.querySelector('span');
    expect(pill?.className).not.toMatch(/bg-accent/);
    expect(pill).toHaveClass(
      'group-aria-[current=page]:bg-surface-sunken',
      'group-aria-[current=page]:border-outline',
    );
  });

  // A 500 is retried once before the error shows.
  it('shows the reference ID when the server fails', async () => {
    const fetchMock = meAnswers(
      Response.json(
        {
          status: 500,
          detail: 'Something went wrong.',
          traceId: '7f3a2c9be1d04a6f8c2e5d7a1b3c4d5e',
        },
        { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    renderAt('/');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.reference('7f3a2c'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows a not-found page for unknown paths', async () => {
    signedIn();

    renderAt('/no-such-page');

    expect(
      await screen.findByRole('heading', { name: messages.notFound.title }),
    ).toBeInTheDocument();
    // Inside the app frame: one main landmark, the duck, and a real button back.
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByText(messages.notFound.body)).toBeInTheDocument();
    expect(document.querySelector('img[src*="Duck"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: messages.notFound.backHome })).toHaveAttribute(
      'href',
      '/',
    );
  });
});

describe('Offline', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('says the phone is offline instead of waiting when the connection drops', async () => {
    onlineManager.setOnline(false);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    renderAt('/');

    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.offline);
  });
});
