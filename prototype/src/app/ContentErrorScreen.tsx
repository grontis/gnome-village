import type { ContentProblem } from '@/core';
import { MessageScreen } from './MessageScreen';

export function ContentErrorScreen({ problems }: { problems: readonly ContentProblem[] }) {
  return (
    <MessageScreen title="Some content files need fixing">
      <p>The game cannot start until these are put right. Fix each file, save it, then reload.</p>
      <ul className="stack">
        {problems.map(({ file, field, message }, index) => (
          <li key={index}>
            <strong>{file}</strong>
            {field ? <>, field <code>{field}</code></> : ', whole file'}: {message}
          </li>
        ))}
      </ul>
    </MessageScreen>
  );
}
