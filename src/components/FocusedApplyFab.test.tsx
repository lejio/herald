import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FocusedApplyFab } from "./FocusedApplyFab";

describe("FocusedApplyFab", () => {
  it("renders nothing when count is 0", () => {
    const { container } = render(
      <FocusedApplyFab count={0} onClick={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the count badge and invokes onClick", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<FocusedApplyFab count={3} onClick={onClick} />);

    const button = screen.getByTestId("focused-apply-fab");
    expect(button).toHaveAccessibleName("Focused Apply (3)");
    expect(button).toHaveTextContent("3");
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
