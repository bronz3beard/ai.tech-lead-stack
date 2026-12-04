/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import type { UIMessage } from '@ai-sdk/react';
import { render, screen } from '@testing-library/react';

// ESM-only packages that Jest does not transform; none of them matter here.
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <div>{children}</div>,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));
jest.mock('react-syntax-highlighter', () => ({ Prism: () => null }));
jest.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({
  vscDarkPlus: {},
}));
jest.mock('../MermaidRenderer', () => ({
  __esModule: true,
  default: () => null,
}));

import ChatMessageList from '../ChatMessageList';

const USER_MESSAGE: UIMessage = {
  id: 'm1',
  role: 'user',
  parts: [{ type: 'text', text: 'Review my plan' }],
};

const SERVER_ERROR = 'No Gemini API key. Add one in Settings.';

describe('ChatMessageList server-reported errors', () => {
  beforeAll(() => {
    // jsdom has no layout, so it does not implement scrolling.
    Element.prototype.scrollIntoView = jest.fn();
  });

  it('shows the error while the reply is still streaming', () => {
    render(
      <ChatMessageList
        messages={[USER_MESSAGE]}
        data={[{ error: SERVER_ERROR }]}
        isLoading
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(SERVER_ERROR);
  });

  it('keeps showing the error after the stream has ended', () => {
    render(
      <ChatMessageList
        messages={[USER_MESSAGE]}
        data={[{ data: { error: SERVER_ERROR } }]}
        isLoading={false}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(SERVER_ERROR);
  });

  it('shows no error box when the server reported none', () => {
    render(
      <ChatMessageList
        messages={[USER_MESSAGE]}
        data={[{ status: 'DONE: ok' }]}
        isLoading={false}
      />
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
