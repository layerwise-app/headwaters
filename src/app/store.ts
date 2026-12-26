// 1 shape for a family wherever it lives: the sample on the landing page, a
// family kept in this browser, a family on the server, or a reader's view.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyOps, checkOps, undoOps, type Clash } from '~/domain/changes';
import { newProblems } from '~/domain/rules';
import { emptyFamily, newId, type Change, type Family, type Op, type Photo, type Role } from '~/domain/types';
import { fetchAdder, fetchChanges, fetchFamily, fetchVersion, sendChange, sendMe, sendName, sendPhoto, sendUndo } from '~/server/functions';
import { readLocal, writeLocal, type LocalFamily } from './local';

export type SaveReply = { ok: true; changeId: string } | { ok: false; message: string; clashes?: Clash[] };
export type Mode = 'sample' | 'local' | 'server' | 'reader';
export type Store = {
  mode: Mode;
  family: Family;
  role: Role;
  me: string;
  canEdit: boolean;
  save: (ops: Op[], summary: string) => Promise<SaveReply>;
  undo: (changeId: string, rest?: boolean) => Promise<SaveReply>;
  loadChanges: () => Promise<Change[]>;
  /** Who added a person, where several people work on 1 river. */
  loadAdder?: (personId: string) => Promise<{ byName: string; at: number } | null>;
  setMe: (personId: string) => void;
  rename: (name: string) => Promise<SaveReply>;
  photoUrl: (photo: Photo, small?: boolean) => string;
  /** Keeps a resized photo and returns what to write in `photo.file`. */
  keepPhoto: (photo: Blob) => Promise<string>;
  /** Set when the last refresh failed. */
  offline: boolean;
};

const LOST = 'The connection dropped, so nothing was saved. Your words are still here. Try again.';

/** Sample photos come in 2 sizes: "x.webp" and "x-small.webp". */
function publicPhoto(photo: Photo, small = false): string {
  if (photo.file.startsWith('data:')) return photo.file;
  const file = `/${photo.file.replace(/^\//, '')}`;
  return small ? file.replace(/\.webp$/, '-small.webp') : file;
}

export const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A family that lives in memory, and in this browser when `keep` is given. */
function useMemoryFamily(mode: Mode, start: LocalFamily, keep?: (next: LocalFamily) => Promise<void>): Store {
  const [state, setState] = useState(start);
  const latest = useRef(state);
  const update = useCallback(
    async (next: LocalFamily) => {
      const before = latest.current;
      latest.current = next;
      try {
        await keep?.(next);
      } catch {
        latest.current = before;
        return false;
      }
      setState(next);
      return true;
    },
    [keep]
  );
  return useMemo<Store>(() => {
    const full = 'This browser has no room left. Create an account to keep a bigger family.';
    const commit = async (ops: Op[], summary: string, undoes?: string): Promise<SaveReply> => {
      const now = latest.current;
      const bad = newProblems(now.family, ops).find((problem) => problem.level === 'impossible');
      if (bad) return { ok: false, message: bad.text };
      const change: Change = { id: newId(), at: Date.now(), by: 'you', byName: 'You', summary, ops, ...(undoes ? { undoes } : {}) };
      const changes = [change, ...now.changes.map((item) => (item.id === undoes ? { ...item, undone: true } : item))];
      const done = await update({ ...now, family: applyOps(now.family, ops), changes });
      return done ? { ok: true, changeId: change.id } : { ok: false, message: full };
    };
    return {
      mode,
      family: state.family,
      role: 'keeper',
      me: state.me,
      canEdit: true,
      offline: false,
      save: async (ops, summary) => {
        const { fits, clashes } = checkOps(latest.current.family, ops);
        return clashes.length ? { ok: false, message: '', clashes } : commit(fits, summary);
      },
      undo: async (changeId, rest) => {
        const change = latest.current.changes.find((item) => item.id === changeId);
        if (!change || change.undone) return { ok: false, message: 'That change was already undone.' };
        const { fits, clashes } = undoOps(latest.current.family, change);
        if (clashes.length && !rest) return { ok: false, message: '', clashes };
        return commit(fits, `Undid: ${change.summary.replace(/^Undid: /, '')}`, change.id);
      },
      loadChanges: async () => latest.current.changes,
      setMe: (me) => void update({ ...latest.current, me }),
      rename: async (name) => ((await update({ ...latest.current, family: { ...latest.current.family, name } })) ? { ok: true, changeId: '' } : { ok: false, message: full }),
      photoUrl: publicPhoto,
      keepPhoto: toDataUrl
    };
  }, [mode, state, update]);
}

export function useSampleStore(sample: Family): Store {
  const start = useMemo(() => ({ family: sample, changes: [], me: sample.person.some((person) => person.id === 'peg-varga') ? 'peg-varga' : '' }), [sample]);
  return useMemoryFamily('sample', start);
}

export function useLocalStore(start: LocalFamily): Store {
  return useMemoryFamily('local', start, writeLocal);
}
export function newLocalFamily(): LocalFamily {
  return { family: emptyFamily(newId(20), 'Our family river'), changes: [], me: '' };
}
export { readLocal };

export function useReaderStore(family: Family, token: string): Store {
  return useMemo<Store>(() => {
    const no = async (): Promise<SaveReply> => ({ ok: false, message: 'This link is for reading.' });
    return {
      mode: 'reader',
      family,
      role: 'reader',
      me: '',
      canEdit: false,
      offline: false,
      save: no,
      undo: no,
      rename: no,
      loadChanges: async () => [],
      setMe: () => {},
      photoUrl: (photo) => `/api/photo/shared/${encodeURIComponent(photo.id)}?reader=${encodeURIComponent(token)}`,
      keepPhoto: async () => ''
    };
  }, [family, token]);
}

export type ServerFamily = { family: Family; version: number; role: Role; me: string };

export function useServerStore(start: ServerFamily, userId: string): Store {
  const [state, setState] = useState(start);
  const [offline, setOffline] = useState(false);
  const latest = useRef(state);
  // 1 save at a time, so quick edits arrive in order.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const familyId = start.family.id;
  const put = useCallback((next: ServerFamily) => {
    latest.current = next;
    setState(next);
  }, []);
  const refresh = useCallback(async () => {
    const reply = await fetchFamily({ data: { familyId } });
    if (reply.ok && reply.data.version >= latest.current.version) put(reply.data);
    return reply;
  }, [familyId, put]);

  // Relatives see each other's changes within a few seconds.
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const reply = await fetchVersion({ data: { familyId } });
          if (stopped) return;
          if (reply.ok && reply.data.version > latest.current.version) await refresh();
          if (!stopped) setOffline(!reply.ok);
        } catch {
          if (!stopped) setOffline(true);
        }
      }
    };
    const timer = setInterval(check, 6000);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [familyId, refresh]);

  return useMemo<Store>(() => {
    const inOrder = <T,>(run: () => Promise<T>): Promise<T> => {
      const next = queue.current.then(run, run);
      queue.current = next.catch(() => {});
      return next;
    };
    const settle = async (reply: Awaited<ReturnType<typeof sendChange>>): Promise<SaveReply> => {
      if (!reply.ok) return { ok: false, message: reply.message };
      const result = reply.data;
      if (!result.saved) {
        if (result.problems.length) return { ok: false, message: result.problems[0]!.text };
        await refresh();
        return { ok: false, message: '', clashes: result.clashes };
      }
      const now = latest.current;
      if (result.version === now.version + 1) put({ ...now, family: applyOps(now.family, result.change.ops), version: result.version });
      else if (result.version > now.version) await refresh();
      return { ok: true, changeId: result.change.id };
    };
    const safely = async (run: () => Promise<SaveReply>): Promise<SaveReply> => {
      try {
        return await inOrder(run);
      } catch {
        return { ok: false, message: LOST };
      }
    };
    return {
      mode: 'server',
      family: state.family,
      role: state.role,
      me: state.me,
      canEdit: state.role !== 'reader',
      offline,
      save: (ops, summary) => {
        const id = newId();
        return safely(async () => settle(await sendChange({ data: { familyId, id, summary, ops: JSON.stringify(ops) } })));
      },
      undo: (changeId, rest) => {
        const id = newId();
        return safely(async () => settle(await sendUndo({ data: { familyId, id, changeId, rest } })));
      },
      loadChanges: async () => {
        const reply = await fetchChanges({ data: { familyId } });
        if (!reply.ok) throw new Error(reply.message);
        return reply.data.changes.map((change) => (change.by === userId ? { ...change, byName: 'You' } : change)) as Change[];
      },
      loadAdder: async (personId) => {
        const reply = await fetchAdder({ data: { familyId, personId } });
        const adder = reply.ok ? reply.data.adder : null;
        return adder && { byName: adder.by === userId ? 'you' : adder.byName, at: adder.at };
      },
      setMe: (personId) => {
        put({ ...latest.current, me: personId });
        void sendMe({ data: { familyId, personId } }).catch(() => {});
      },
      rename: (name) =>
        safely(async () => {
          const reply = await sendName({ data: { familyId, name } });
          if (!reply.ok) return { ok: false, message: reply.message };
          put({ ...latest.current, family: { ...latest.current.family, name: reply.data.name } });
          return { ok: true, changeId: '' };
        }),
      photoUrl: (photo) => `/api/photo/${familyId}/${encodeURIComponent(photo.id)}`,
      keepPhoto: async (photo) => {
        const form = new FormData();
        form.set('familyId', familyId);
        form.set('file', new File([photo], 'photo', { type: photo.type }));
        const reply = await sendPhoto({ data: form });
        if (!reply.ok) throw new Error(reply.message);
        return reply.data.key;
      }
    };
  }, [state, offline, familyId, userId, put, refresh]);
}
