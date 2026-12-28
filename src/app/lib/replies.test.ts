import { describe, expect, it } from 'vitest';

function remoteMessage(id: string, createdAt: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    conversationId: 'canal-1',
    authorId: 'otro',
    authorName: 'Otra',
    content: `mensaje ${id}`,
    createdAt,
    editedAt: null,
    reactions: [],
    ...extra,
  };
}

describe('responder a un mensaje', () => {
  it('guarda la vista previa del mensaje citado al enviar', async () => {
    const store = await import('../store/store');
    store.actions.resetAll({ demo: false });
    store.mergeRemote({
      peers: { otro: { name: 'Otra', handle: 'otra' } },
      messages: { 'canal-1': [remoteMessage('m-1', 1_000)] as never },
    });

    store.actions.sendMessage('canal-1', 'respuesta', 'm-1');
    const sent = store.getState().messages['canal-1'].at(-1)!;
    expect(sent.content).toBe('respuesta');
    expect(sent.replyTo).toEqual({ id: 'm-1', authorName: 'Otra', content: 'mensaje m-1' });
  });

  it('conserva la cita cuando el mensaje llega de la base', async () => {
    const store = await import('../store/store');
    store.actions.resetAll({ demo: false });
    store.mergeRemote({
      messages: {
        'canal-1': [
          remoteMessage('m-1', 1_000, {
            replyToId: 'm-0',
            replyTo: { id: 'm-0', authorName: 'Otra', content: 'el original' },
          }),
        ] as never,
      },
    });
    const msg = store.getState().messages['canal-1'][0];
    expect(msg.replyTo).toEqual({ id: 'm-0', authorName: 'Otra', content: 'el original' });
  });

  it('sin cita, el mensaje no lleva respuesta', async () => {
    const store = await import('../store/store');
    store.actions.resetAll({ demo: false });
    store.mergeRemote({ messages: { 'canal-1': [remoteMessage('m-1', 1_000)] as never } });
    expect(store.getState().messages['canal-1'][0].replyTo).toBeUndefined();
  });
});
