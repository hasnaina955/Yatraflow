export function AdminListSelect<Key extends string>({ label, name, value, options, onChange }: {
  label: string
  name?: string
  value: Key
  options: ReadonlyArray<readonly [Key, string]>
  onChange: (value: Key) => void
}) {
  return (
    <label className="adm-list-select">
      <span>{label}</span>
      <select className="select" aria-label={name} value={value} onChange={event => {
        const choice = options.find(([key]) => key === event.target.value)
        if (choice) onChange(choice[0])
      }}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  )
}
