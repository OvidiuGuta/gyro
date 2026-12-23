import { TestBed } from '@angular/core/testing';
import { NewTaskForm } from './new-task-form';

function mount() {
  const fixture = TestBed.createComponent(NewTaskForm);
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  const added: string[] = [];
  fixture.componentInstance.add.subscribe((title) => added.push(title));
  const input = element.querySelector('input');
  const button = element.querySelector('button');
  if (!input || !button) throw new Error('Expected a title input and a submit button');
  const type = (title: string) => {
    input.value = title;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const submit = () => {
    element.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  };
  return { fixture, input, button, added, type, submit };
}

describe('NewTaskForm', () => {
  it('emits the trimmed title and clears the field', () => {
    const { input, button, added, type, submit } = mount();
    type('  Ship it ');
    expect(button.disabled).toBe(false);

    submit();

    expect(added).toEqual(['Ship it']);
    expect(input.value).toBe('');
    expect(button.disabled).toBe(true);
  });

  it.each(['', '   '])('cannot submit the empty title "%s"', (title) => {
    const { button, added, type, submit } = mount();
    type(title);

    expect(button.disabled).toBe(true);
    submit();
    expect(added).toEqual([]);
  });

  it('shows a title it is given back', () => {
    const { fixture, input, button } = mount();

    fixture.componentRef.setInput('title', 'Try again');
    fixture.detectChanges();

    expect(input.value).toBe('Try again');
    expect(button.disabled).toBe(false);
  });
});
