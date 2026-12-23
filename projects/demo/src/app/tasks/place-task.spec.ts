import { tasks as seed, type Task } from '@gyro/mocks';
import { placeTask } from './place-task';

const [first, second, third] = seed;

describe('placeTask', () => {
  it.each([undefined, 'open'] as const)(
    'replaces a task the "%s" list holds, keeping its position',
    (status) => {
      const renamed: Task = { ...second, title: 'Renamed' };

      expect(placeTask([second, third], renamed, status)).toEqual([renamed, third]);
    },
  );

  it.each([
    { position: 'first', id: '1', held: ['2', '3'] },
    { position: 'between its neighbours', id: '2', held: ['1', '3'] },
    { position: 'last', id: '10', held: ['2', '9'] },
  ])('adds a task that now matches the status $position, ordered by id', ({ id, held }) => {
    const done = (taskId: string): Task => ({ ...first, id: taskId });

    const placed = placeTask(held.map(done), done(id), 'done');

    expect(placed.map((task) => task.id)).toEqual(
      [...held, id].sort((a, b) => Number(a) - Number(b)),
    );
  });

  it('removes a task that no longer matches the status', () => {
    expect(placeTask([second, third], { ...second, status: 'done' }, 'open')).toEqual([third]);
  });

  it('leaves a list the task neither belongs to nor sits in with the same items', () => {
    expect(placeTask([second, third], first, 'open')).toEqual([second, third]);
  });

  it('never changes the list it is given', () => {
    const list = Object.freeze([third]);

    expect(placeTask(list, second, 'open')).toEqual([second, third]);
  });
});
