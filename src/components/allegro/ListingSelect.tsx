import { useEffect, useRef, useState, type SelectHTMLAttributes } from "react";
import { Select } from "antd";
/** Native value bridge for the existing listing controller and FormData. */
export default function ListingSelect({
  label,
  options = [],
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  options?: { value: string; label: string }[];
}) {
  const ref = useRef<HTMLSelectElement>(null);
  const [state, setState] = useState({
    value: String(props.defaultValue || ""),
    disabled: !!props.disabled,
    options,
  });
  useEffect(() => {
    const read = () => {
      const el = ref.current;
      if (el)
        setState({
          value: el.value,
          disabled: el.disabled,
          options: [...el.options].map((o) => ({
            value: o.value,
            label: o.text,
          })),
        });
    };
    const observer = new MutationObserver(read);
    observer.observe(ref.current!, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    window.addEventListener("allegro:settings-updated", read);
    window.addEventListener("allegro:editor-reset", read);
    read();
    return () => {
      observer.disconnect();
      window.removeEventListener("allegro:settings-updated", read);
      window.removeEventListener("allegro:editor-reset", read);
    };
  }, []);
  return (
    <>
      <Select
        aria-label={label}
        className="w-full"
        value={state.value}
        disabled={state.disabled}
        options={state.options}
        onChange={(value) => {
          const el = ref.current!;
          el.value = value;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          setState((current) => ({ ...current, value }));
        }}
      />
      <select {...props} ref={ref} hidden aria-hidden="true" tabIndex={-1}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </>
  );
}
