import { useState } from "react";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TagInput } from "./TagInput";

function ControlledTagInput({
  initial = [] as string[],
  onChange,
}: {
  initial?: string[];
  onChange?: (values: string[]) => void;
}) {
  const [values, setValues] = useState(initial);
  return (
    <TagInput
      values={values}
      onChange={(next) => {
        setValues(next);
        onChange?.(next);
      }}
    />
  );
}

describe("TagInput", () => {
  it("commits a tag on Enter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { getByRole, getByText } = render(
      <ControlledTagInput onChange={onChange} />,
    );

    await user.type(getByRole("textbox"), "remote{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(["remote"]);
    expect(getByText("remote")).toBeInTheDocument();
  });

  it("tokenizes comma-separated paste and dedupes case-insensitively", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { getByRole } = render(
      <ControlledTagInput initial={["Remote"]} onChange={onChange} />,
    );

    const input = getByRole("textbox");
    await user.click(input);
    await user.paste("remote, hybrid\nonsite");
    expect(onChange).toHaveBeenLastCalledWith(["Remote", "hybrid", "onsite"]);
  });

  it("removes a tag via the remove button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { getByRole } = render(
      <ControlledTagInput initial={["a", "b"]} onChange={onChange} />,
    );

    await user.click(getByRole("button", { name: "Remove a" }));
    expect(onChange).toHaveBeenLastCalledWith(["b"]);
  });

  it("removes the last tag on Backspace when draft is empty", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { getByRole } = render(
      <ControlledTagInput initial={["keep", "drop"]} onChange={onChange} />,
    );

    await user.click(getByRole("textbox"));
    await user.keyboard("{Backspace}");
    expect(onChange).toHaveBeenLastCalledWith(["keep"]);
  });
});
