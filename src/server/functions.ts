// Every function the browser can call. Each one hands over to a service that
// checks the caller's role itself; nothing here trusts the page.

import { createServerFn } from '@tanstack/react-start';
import { redactLiving } from '~/domain/privacy';
import type { Role } from '~/domain/types';
import { sampleFamily } from '~/sample';
import * as families from './families';
import * as people from './people';
import { uploadPhoto } from './photos';
import { reply } from './request';

const take = <T>() => (input: T) => {
  if (!input || typeof input !== 'object') throw new Error('Nothing was sent.');
  return input;
};
type InFamily = { familyId: string };

/** The sample goes through the same door as any shared family: living people are hidden here. */
export const fetchSample = createServerFn({ method: 'GET' }).handler(() => redactLiving(sampleFamily));

export const fetchFamilies = createServerFn({ method: 'GET' }).handler(() => reply((context, actor) => families.listFamilies(context, actor)));
export const fetchFamily = createServerFn({ method: 'GET' })
  .validator(take<InFamily>())
  .handler(({ data }) => reply((context, actor) => families.getFamily(context, actor, data.familyId)));
export const fetchVersion = createServerFn({ method: 'GET' })
  .validator(take<InFamily>())
  .handler(({ data }) => reply((context, actor) => families.getVersion(context, actor, data.familyId)));
export const fetchReaderView = createServerFn({ method: 'GET' })
  .validator(take<{ token: string }>())
  .handler(({ data }) => reply((context) => families.getReaderView(context, data.token)));
export const fetchReaderVersion = createServerFn({ method: 'GET' })
  .validator(take<{ token: string }>())
  .handler(({ data }) => reply((context) => families.getReaderVersion(context, data.token)));
export const fetchAdder = createServerFn({ method: 'GET' })
  .validator(take<InFamily & { personId: string }>())
  .handler(({ data }) => reply((context, actor) => families.getAdder(context, actor, data.familyId, data.personId)));
export const fetchChanges = createServerFn({ method: 'GET' })
  .validator(take<InFamily & { before?: number }>())
  .handler(({ data }) => reply((context, actor) => families.listChanges(context, actor, data.familyId, data.before)));
export const fetchMembers = createServerFn({ method: 'GET' })
  .validator(take<InFamily>())
  .handler(({ data }) => reply((context, actor) => people.listMembers(context, actor, data.familyId)));
export const fetchAsks = createServerFn({ method: 'GET' })
  .validator(take<InFamily>())
  .handler(({ data }) => reply((context, actor) => people.listAsks(context, actor, data.familyId)));
export const fetchInvitation = createServerFn({ method: 'GET' })
  .validator(take<{ token: string }>())
  .handler(({ data }) => reply((context, actor) => people.getInvitation(context, actor, data.token)));
export const fetchAskPage = createServerFn({ method: 'GET' })
  .validator(take<{ token: string }>())
  .handler(({ data }) => reply((context) => people.getAskPage(context, data.token)));

export const startFamily = createServerFn({ method: 'POST' })
  .validator(take<{ id: string; name: string; ops: string; personId?: string }>())
  .handler(({ data }) => reply((context, actor) => families.createFamily(context, actor, { ...data, ops: JSON.parse(data.ops) })));
export const sendChange = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { id: string; summary: string; ops: string }>())
  .handler(({ data }) => reply((context, actor) => families.saveChange(context, actor, data.familyId, { ...data, ops: JSON.parse(data.ops) })));
export const sendUndo = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { id: string; changeId: string; rest?: boolean }>())
  .handler(({ data }) => reply((context, actor) => families.undoChange(context, actor, data.familyId, data)));
export const sendName = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { name: string }>())
  .handler(({ data }) => reply((context, actor) => families.renameFamily(context, actor, data.familyId, data.name)));
export const sendMe = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { personId: string }>())
  .handler(({ data }) => reply((context, actor) => families.setMe(context, actor, data.familyId, data.personId)));
export const sendReaderLink = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { on: boolean }>())
  .handler(({ data }) => reply((context, actor) => families.setReaderLink(context, actor, data.familyId, data.on === true)));
export const sendDelete = createServerFn({ method: 'POST' })
  .validator(take<InFamily>())
  .handler(({ data }) => reply((context, actor) => families.deleteFamily(context, actor, data.familyId)));
export const sendInvitation = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { role: string; name?: string; email?: string }>())
  .handler(({ data }) => reply((context, actor) => people.createInvitation(context, actor, data.familyId, data)));
export const sendCancel = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { id: string }>())
  .handler(({ data }) => reply((context, actor) => people.cancelInvitation(context, actor, data.familyId, data.id)));
export const sendRole = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { userId: string; role: Role | 'remove' }>())
  .handler(({ data }) => reply((context, actor) => people.setRole(context, actor, data.familyId, data.userId, data.role)));
export const sendAccept = createServerFn({ method: 'POST' })
  .validator(take<{ token: string }>())
  .handler(({ data }) => reply((context, actor) => people.acceptInvitation(context, actor, data.token)));
export const sendAsk = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { name: string; email?: string; greeting?: string; questions: { text: string; personId?: string; photoId?: string }[] }>())
  .handler(({ data }) => reply((context, actor) => people.createAsk(context, actor, data.familyId, data)));
export const sendCloseAsk = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { id: string }>())
  .handler(({ data }) => reply((context, actor) => people.closeAsk(context, actor, data.familyId, data.id)));
export const sendAnswerPage = createServerFn({ method: 'POST' })
  .validator(take<{ token: string; answers: { questionId: string; text: string }[] }>())
  .handler(({ data }) => reply((context) => people.sendAnswers(context, data.token, data)));
export const sendDecision = createServerFn({ method: 'POST' })
  .validator(take<InFamily & { id: string; keep: boolean; text?: string; title?: string }>())
  .handler(({ data }) => reply((context, actor) => people.decideAnswer(context, actor, data.familyId, data)));
export const sendPhoto = createServerFn({ method: 'POST' })
  .validator((data: FormData) => {
    const file = data.get('file');
    const familyId = data.get('familyId');
    if (!(file instanceof File) || typeof familyId !== 'string') throw new Error('Choose a photo.');
    return { file, familyId };
  })
  .handler(({ data }) => reply((context, actor) => uploadPhoto(context, actor, data.familyId, data.file)));
