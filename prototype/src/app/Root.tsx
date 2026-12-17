import { Suspense, use } from 'react';
import { App } from './App';
import { ContentErrorScreen } from './ContentErrorScreen';
import { ErrorBoundary } from './ErrorBoundary';
import { MessageScreen } from './MessageScreen';
import type { Startup } from './startup';

function Started({ startup }: { startup: Promise<Startup> }) {
  const result = use(startup);
  switch (result.status) {
    case 'ready':
      return <App services={result.services} />;
    case 'bad_content':
      return <ContentErrorScreen problems={result.problems} />;
    case 'already_open':
      return (
        <MessageScreen title="Gnome Village is already open">
          <p>
            It is open in another tab or window, and only one can be used at a time. Go back to that one, or
            close it and reload this page.
          </p>
        </MessageScreen>
      );
    case 'no_storage':
      return (
        <MessageScreen title="This browser cannot save sessions">
          <p>
            Gnome Village keeps every answer in the browser&rsquo;s storage, and that storage is not
            available. Sessions cannot start, because the answers would be lost.
          </p>
          <p>
            This can happen in a private window, when site data is blocked, or when the disk is full.
            Open the page in a normal window and try again.
          </p>
        </MessageScreen>
      );
  }
}

/** @param props.startup made outside React, so that rendering twice does not start the app twice */
export function Root({ startup }: { startup: Promise<Startup> }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<main className="page"><h1>Getting ready&hellip;</h1></main>}>
        <Started startup={startup} />
      </Suspense>
    </ErrorBoundary>
  );
}
