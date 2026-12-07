import type { FormFieldInfo, FormInfo } from '@hilvana/core';
import type { Strings } from './i18n';
import { Check } from './security';
import type { FormValue, Options } from './tools';

type Set = <K extends keyof Options>(key: K, value: Options[K]) => void;

/**
 * One input per form field, of the kind the field asks for. Only what the person changes goes into the
 * recipe: untouched fields keep whatever the PDF already says (which this page never reads out).
 */
export function FormPanel({ s, form, o, set }: { s: Strings; form: FormInfo; o: Options; set: Set }) {
  const f = s.form;
  const values = o.formValues;
  // An empty value means "leave as it is", except when the person asked to clear the field (`clear`).
  const put = (name: string, value: FormValue | undefined, clear = false) => {
    const next = { ...values };
    if (clear) next[name] = '';
    else if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) delete next[name];
    else next[name] = value;
    set('formValues', next);
  };
  const editable = form.fields.filter((x) => x.type !== 'signature' && !x.readOnly);
  const changed = Object.keys(values).length;

  return (
    <div class="security form-fill">
      <p class="hint">{f.how}</p>
      {form.xfa && <p class="hint">{f.xfa}</p>}
      <div class="field-group form-fields">
        {form.fields.map((field, i) => <FieldInput key={field.name} s={s} id={`ff-${i}`} field={field} value={values[field.name]} onChange={(v, clear) => put(field.name, v, clear)} />)}
      </div>
      <p class="redact-status" role="status">{f.count(changed, editable.length)}</p>
      <Check label={f.flatten} hint={f.flattenHint} checked={o.formFlatten} onChange={(v) => set('formFlatten', v)} />
    </div>
  );
}

function FieldInput({ s, id, field, value, onChange }: { s: Strings; id: string; field: FormFieldInfo; value: FormValue | undefined; onChange: (v: FormValue | undefined, clear?: boolean) => void }) {
  const f = s.form;
  const label = `${field.label ?? field.name}${field.required ? ` (${f.required})` : ''}`;
  const notes = [
    field.pages.length ? f.page(field.pages.join(', ')) : '',
    field.type === 'signature' ? f.signature : field.readOnly ? f.readOnly : field.hasValue && field.type !== 'checkbox' ? f.hasValue : '',
    field.maxLength !== undefined ? f.max(field.maxLength) : '',
  ].filter(Boolean).join(' · ');
  const hintId = `${id}-hint`;
  const locked = field.readOnly || field.type === 'signature';
  // A field that came filled in shows empty here (this page does not read values out of the PDF), so
  // leaving it empty keeps its value. Emptying it is a change of its own (QA, 7 December 2026).
  const cleared = value === '';
  const clearBox = field.hasValue && field.type !== 'checkbox' && !locked
    ? <label class="check form-clear"><input type="checkbox" checked={cleared} onChange={(e) => onChange(undefined, e.currentTarget.checked)} /><span>{f.clearField}</span></label>
    : null;
  const hint = notes || clearBox ? <>{notes && <p class="hint" id={hintId}>{notes}</p>}{clearBox}</> : null;
  const disabled = locked || cleared;

  if (field.type === 'checkbox') {
    const checked = typeof value === 'boolean' ? value : field.hasValue;
    return (
      <div class="field">
        <label class="check">
          <input type="checkbox" checked={checked} disabled={disabled} aria-describedby={notes ? hintId : undefined} onChange={(e) => onChange(e.currentTarget.checked === field.hasValue ? undefined : e.currentTarget.checked)} />
          <span>{label}</span>
        </label>
        {hint}
      </div>
    );
  }
  if (field.type === 'radio' || (field.type === 'list' && field.multiple)) {
    const multiple = field.type === 'list';
    const chosen = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    return (
      <fieldset class="checks" aria-describedby={notes ? hintId : undefined}>
        <legend>{label}</legend>
        {(field.options ?? []).map((opt) => (
          <label key={opt} class="check">
            <input type={multiple ? 'checkbox' : 'radio'} name={id} value={opt} checked={chosen.includes(opt)} disabled={disabled}
              onChange={(e) => {
                if (!multiple) return onChange(opt);
                const on = e.currentTarget.checked;
                onChange(on ? [...chosen, opt] : chosen.filter((x) => x !== opt));
              }} />
            <span>{opt}</span>
          </label>
        ))}
        {hint}
      </fieldset>
    );
  }
  if ((field.type === 'dropdown' || field.type === 'list') && !field.editable) {
    return (
      <div class="field">
        <label for={id}>{label}</label>
        <select id={id} value={typeof value === 'string' ? value : ''} disabled={disabled} aria-describedby={notes ? hintId : undefined} onChange={(e) => onChange(e.currentTarget.value || undefined)}>
          <option value="">{f.choose}</option>
          {(field.options ?? []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
        {hint}
      </div>
    );
  }
  // Text, and dropdowns that also take free text (with their options as suggestions).
  const text = typeof value === 'string' ? value : '';
  const listId = field.editable ? `${id}-options` : undefined;
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {field.multiline
        ? <textarea id={id} rows={3} value={text} disabled={disabled} maxLength={field.maxLength} aria-describedby={notes ? hintId : undefined} onInput={(e) => onChange(e.currentTarget.value)} />
        : <input id={id} type="text" value={text} disabled={disabled} maxLength={field.maxLength} list={listId} autocomplete="off" aria-describedby={notes ? hintId : undefined} onInput={(e) => onChange(e.currentTarget.value)} />}
      {listId && <datalist id={listId}>{(field.options ?? []).map((opt) => <option key={opt} value={opt} />)}</datalist>}
      {hint}
    </div>
  );
}
