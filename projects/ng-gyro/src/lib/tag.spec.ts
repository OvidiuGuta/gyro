import { defineTag, invalidationOnly, type Tag, type TypedTag } from './tag';

interface Task {
  id: string;
  title: string;
}

describe('defineTag', () => {
  it('builds a static tag from its name', () => {
    const all = defineTag('tasks');

    expect(all()).toBe('tasks');
  });

  it('builds a parameterized tag from its typed arguments', () => {
    const byId = defineTag((id: string) => `task:${id}`);

    expect(byId('7')).toBe('task:7');
  });

  it('brands both kinds, so a plain string is not a Tag', () => {
    const all = defineTag('tasks');
    const byId = defineTag((id: string) => `task:${id}`);

    expectTypeOf(all).returns.toEqualTypeOf<Tag>();
    expectTypeOf(byId).returns.toEqualTypeOf<Tag>();
    expectTypeOf(byId).parameters.toEqualTypeOf<[id: string]>();
    expectTypeOf<string>().not.toExtend<Tag>();

    // @ts-expect-error a plain string is not a Tag
    const plain: Tag = 'tasks';
    expect(plain).toBe('tasks');
  });
});

describe('defineTag with a data type', () => {
  it('builds Typed Tags from a name or from typed arguments', () => {
    const all = defineTag<Task[]>('tasks');
    const byId = defineTag<Task, [id: string]>((id) => `task:${id}`);

    expect(all()).toBe('tasks');
    expect(byId('7')).toBe('task:7');
    expectTypeOf(all).toEqualTypeOf<() => TypedTag<Task[]>>();
    expectTypeOf(byId).toEqualTypeOf<(id: string) => TypedTag<Task>>();
  });

  it('gives tags usable wherever a Tag is, but a plain tag is not a Typed Tag', () => {
    const typed = defineTag<Task[]>('tasks');
    const plain = defineTag('tasks');

    const tags: Tag[] = [typed(), plain()];
    // @ts-expect-error a plain tag declares no data type
    const asTyped: TypedTag<Task[]> = plain();
    // @ts-expect-error the declared data types differ
    const asOther: TypedTag<Task> = typed();

    expect(tags).toEqual([asTyped, asOther]);
  });
});

describe('invalidationOnly', () => {
  it('marks a Typed Tag as a plain one, told apart from the original', () => {
    const byId = defineTag<Task, [id: string]>((id) => `task:${id}`);

    const marked = invalidationOnly(byId('7'));

    expectTypeOf(marked).toEqualTypeOf<Tag>();
    expect(marked).not.toBe(byId('7'));
    expect(marked).toBe(invalidationOnly(byId('7')));
    expect(marked).not.toBe(invalidationOnly(byId('8')));
  });

  it('takes Typed Tags only, as a plain tag never needs it', () => {
    const plain = defineTag('tasks');

    // @ts-expect-error a plain tag is already invalidation only
    expect(invalidationOnly(plain())).not.toBe(plain());
  });
});
