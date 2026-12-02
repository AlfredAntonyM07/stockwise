import { useEffect, useState } from 'react'
import Modal from './Modal'

export default function RecordModal({ open, onClose, title, subtitle, fields, values, onSubmit, validate, readOnly = false, size = 'medium' }) {
  const [form, setForm] = useState(values || {})
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => { setForm(values || {}); setError('') }, [values, open])

  function update(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
    setError('')
  }

  async function submit(event) {
    event.preventDefault()
    const validationError = validate?.(form)
    if (validationError) {
      setError(validationError)
      return
    }
    setSubmitting(true)
    try {
      await onSubmit(form)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} size={size}>
      <form className="record-form" onSubmit={submit}>
        <div className="record-fields">
          {fields.map((field) => <label key={field.key} className={field.wide ? 'field-wide' : ''}>
            {field.label}
            {readOnly ? <div className="detail-value">{field.render ? field.render(form[field.key], form) : (form[field.key] || '—')}</div> :
              field.options ? <select required={field.required !== false} value={form[field.key] ?? ''} onChange={(event) => update(field.key, event.target.value)}>
                {field.options.map((option) => <option key={option.value ?? option} value={option.value ?? option}>{option.label ?? option}</option>)}
              </select> :
                <input type={field.type || 'text'} required={field.required !== false} min={field.min} step={field.step} value={form[field.key] ?? ''} placeholder={field.placeholder || ''} onChange={(event) => update(field.key, event.target.value)} />}
            {field.hint && <small className="field-hint">{field.hint}</small>}
          </label>)}
        </div>
        {error && <div className="form-message record-form-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="button button-secondary" onClick={onClose} disabled={submitting}>{readOnly ? 'Close' : 'Cancel'}</button>
          {!readOnly && <button type="submit" className="button button-primary" disabled={submitting}>{submitting ? 'Saving…' : values?.id ? 'Save changes' : 'Create'}</button>}
        </div>
      </form>
    </Modal>
  )
}
