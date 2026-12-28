// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Dialog } from "radix-ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ImagePreview, ImagePreviewContent, PreviewGroup, VideoPreview } from "./image-preview";

vi.mock("@/lib/locale", () => ({ useLocale: () => ({ locale: "en", intlLocale: "en-US", t: (_id: string, en: string) => en }) }));

// Recent Chrome returns a promise here, which React would take for an effect cleanup.
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(async () => {}); });
afterEach(cleanup);

const dialog = () => screen.getByRole("dialog");
const shown = () => within(dialog()).getByRole("heading").textContent;
const press = (key: string) => fireEvent.keyDown(within(dialog()).getByRole("button", { name: "Close preview" }), { key });

function Job({ second = true }: { second?: boolean }) {
  return (
    <PreviewGroup>
      <ImagePreview src="/a" name="a.png" />
      <ImagePreview src="/a" name="a.png again" />
      {second && <ImagePreview src="/b" name="b.png" actions={<button type="button">Trash</button>} />}
      <VideoPreview src="/c" name="c.mp4" />
    </PreviewGroup>
  );
}

it("steps through a job's files once each, in page order, and around the ends", () => {
  render(<Job />);
  fireEvent.click(screen.getByRole("button", { name: "Preview a.png again" }));
  expect(within(within(dialog()).getByRole("group", { name: "All images" })).getAllByRole("button")).toHaveLength(3);
  expect(shown()).toBe("a.png");
  press("ArrowRight");
  expect(shown()).toBe("b.png");
  expect(within(dialog()).getByRole("button", { name: "Trash" })).toBeTruthy();
  fireEvent.click(within(dialog()).getByRole("button", { name: "Next" }));
  expect(shown()).toBe("c.mp4");
  expect(within(dialog()).queryByRole("group", { name: "Image zoom" })).toBeNull();
  press("ArrowRight");
  expect(shown()).toBe("a.png");
  press("ArrowLeft");
  expect(shown()).toBe("c.mp4");
  fireEvent.click(within(dialog()).getByRole("button", { name: "b.png" }));
  expect(shown()).toBe("b.png");
});

it("closes when the image on show is removed, and stays when another is", () => {
  const { rerender } = render(<Job />);
  fireEvent.click(screen.getByRole("button", { name: "Preview b.png" }));
  rerender(<Job second={false} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(<Job />);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Preview a.png" }));
  rerender(<Job second={false} />);
  expect(shown()).toBe("a.png");
  expect(within(within(dialog()).getByRole("group", { name: "All images" })).getAllByRole("button")).toHaveLength(2);
});

it("opens a replaceable photo alone and follows its replacement", () => {
  const Slot = ({ src }: { src: string }) => <PreviewGroup><ImagePreview src={src} name={src} replaceable /><ImagePreview src="/other" name="other" /></PreviewGroup>;
  const { rerender } = render(<Slot src="/old" />);
  fireEvent.click(screen.getByRole("button", { name: "Preview /old" }));
  expect(within(dialog()).queryByRole("button", { name: "Next" })).toBeNull();
  rerender(<Slot src="/new" />);
  expect(shown()).toBe("/new");
});

it("shows the whole photo again after closing a zoomed preview", () => {
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(2000);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 900, 600));
  render(<Dialog.Root><Dialog.Trigger>Open</Dialog.Trigger><ImagePreviewContent src="/a" name="a.png" /></Dialog.Root>);
  const scale = () => within(dialog()).getByRole("button", { name: "Fit image" }).textContent;
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  press("+");
  expect(scale()).toBe("1.5×");
  fireEvent.click(within(dialog()).getByRole("button", { name: "Close preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(scale()).toBe("1×");
  vi.restoreAllMocks();
});
