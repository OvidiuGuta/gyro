import { tasks as seed, type Task } from '@gyro/mocks';
import { placeTask } from './place-task';
import {
  isTemporary,
  replaceTemporary,
  replaceTemporaryInFeed,
  temporaryTask,
} from './temporary-task';

const [first, second, third] = seed;
const saved: Task = { ...third, id: '4', title: 'Created' };

describe('temporaryTask', () => {
  it('is an open task told apart from the ones the server sends', () => {
    const waiting = temporaryTask('Created', 1);

    expect(waiting).toMatchObject({ title: 'Created', status: 'open' });
    expect(isTemporary(waiting)).toBe(true);
    expect(seed.some(isTemporary)).toBe(false);
  });

  it('is placed after every server task, in the order the creates were made', () => {
    const ninth = temporaryTask('Ninth', 9);
    const tenth = temporaryTask('Tenth', 10);

    const placed = placeTask(placeTask([...seed, saved], tenth, undefined), ninth, undefined);

    expect(placed).toEqual([...seed, saved, ninth, tenth]);
  });
});

describe('replaceTemporary', () => {
  const waiting = temporaryTask('Created', 1);

  it.each([undefined, 'open'] as const)(
    'puts the saved task where the temporary one was in the "%s" list',
    (status) => {
      expect(replaceTemporary([second, third, waiting], saved, status)).toEqual([
        second,
        third,
        saved,
      ]);
    },
  );

  it('leaves a list of another status without the saved task', () => {
    expect(replaceTemporary([first], saved, 'done')).toEqual([first]);
  });

  it('keeps the copy a fetch already brought, and drops the temporary task beside it', () => {
    const fetched: Task = { ...saved, title: 'Renamed since', version: 2 };

    expect(replaceTemporary([third, fetched, waiting], saved, undefined)).toEqual([third, fetched]);
  });
});

describe('replaceTemporaryInFeed', () => {
  const waiting = temporaryTask('Created', 1);

  it('puts the saved task at the top, where the temporary one was', () => {
    expect(replaceTemporaryInFeed([waiting, third, second], saved)).toEqual([saved, third, second]);
  });

  it('keeps the copy a fetch already brought, and drops the temporary task beside it', () => {
    const newer: Task = { ...third, id: '5' };
    const fetched: Task = { ...saved, title: 'Renamed since', version: 2 };

    expect(replaceTemporaryInFeed([waiting, newer, fetched, third], saved)).toEqual([
      newer,
      fetched,
      third,
    ]);
  });
});
