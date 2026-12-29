export function Filter({ label, name, value, options, any = 'Any' }: {
  label: string; name: string; value: string; options: (string | [string, string])[]; any?: string;
}) {
  return <label>{label}<select name={name} defaultValue={value}><option value="">{any}</option>
    {options.map(option => {
      const [key, text] = typeof option === 'string' ? [option, option] : option;
      return <option key={key} value={key}>{text}</option>;
    })}
  </select></label>;
}
