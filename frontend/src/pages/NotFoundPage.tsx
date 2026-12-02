import { Link } from 'react-router';
import duckMarkUrl from '../../../design-system/logos/duck-mark.svg';
import { messages } from '../messages';

/** Inside the app frame (its main landmark and tab bar): the duck, a line, and the way back. */
export function NotFoundPage() {
  return (
    <section className="flex flex-col items-center gap-space-4 py-space-6 text-center lg:max-w-md">
      <img src={duckMarkUrl} alt="" className="size-20" />
      <h1 className="type-title">{messages.notFound.title}</h1>
      <p className="text-ink-muted">{messages.notFound.body}</p>
      <Link
        to="/"
        className="flex min-h-12 items-center rounded-md border-bold border-outline px-space-5 font-semibold"
      >
        {messages.notFound.backHome}
      </Link>
    </section>
  );
}
