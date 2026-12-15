import { Select } from '../Select'
export function AdminListSelect<Key extends string>({ label, name, value, options, onChange }: {
  label: string
  name?: string
  value: Key
  options: ReadonlyArray<readonly [Key, string]>
  onChange: (value: Key) => void
}) {
  return (
    <div className="adm-list-select">
      <span>{label}</span>
      <Select aria-label={name ?? label} value={value}
        options={options.map(([key, text]) => ({ value: key, label: text }))}
        onChange={v => {
          const choice = options.find(([key]) => key === v)
          if (choice) onChange(choice[0])
        }} />
    </div>
  )
}
