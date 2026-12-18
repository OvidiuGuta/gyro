import { defineTag, type Tag } from './tag';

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
