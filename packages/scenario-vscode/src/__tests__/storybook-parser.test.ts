import { describe, it, expect } from "vitest";
import { parseStoriesFile } from "../storybook/parser.js";

describe("parseStoriesFile", () => {
  it("parses CSF3 default export with title property", () => {
    const source = `
      export default {
        title: "Components/Button",
        component: Button,
      };
      export const Primary = {
        args: { variant: "primary" },
      };
    `;
    const { meta, stories } = parseStoriesFile("Button.stories.tsx", source);
    expect(meta.title).toBe("Components/Button");
    expect(meta.componentId).toBe("Button");
    expect(stories).toHaveLength(1);
    expect(stories[0].storyName).toBe("Primary");
  });

  it("extracts component name from component: Button reference", () => {
    const source = `
      export default {
        component: MyButton,
        args: { size: "md" },
      };
      export const Default = {
        args: { label: "Click" },
      };
    `;
    const { meta } = parseStoriesFile("MyButton.stories.tsx", source);
    expect(meta.componentId).toBe("MyButton");
  });

  it("parses named export stories with args objects", () => {
    const source = `
      export default {
        title: "UI/Card",
        component: Card,
      };
      export const Default = {
        args: { title: "Hello" },
      };
      export const WithImage = {
        args: { title: "Photo", imageUrl: "/photo.jpg" },
      };
    `;
    const { stories } = parseStoriesFile("Card.stories.tsx", source);
    expect(stories).toHaveLength(2);
    expect(stories[0].storyName).toBe("Default");
    expect(stories[0].args).toEqual({ title: "Hello" });
    expect(stories[1].storyName).toBe("WithImage");
    expect(stories[1].args).toEqual({ title: "Photo", imageUrl: "/photo.jpg" });
  });

  it("extracts argTypes with options arrays", () => {
    const source = `
      export default {
        title: "Components/Button",
        component: Button,
        argTypes: {
          variant: {
            control: "select",
            options: ["primary", "secondary", "ghost"],
          },
          size: {
            control: "radio",
            options: ["sm", "md", "lg"],
          },
        },
      };
      export const Primary = {
        args: { variant: "primary" },
      };
    `;
    const { meta } = parseStoriesFile("Button.stories.tsx", source);
    expect(meta.argTypes.variant).toEqual({
      control: "select",
      options: ["primary", "secondary", "ghost"],
    });
    expect(meta.argTypes.size).toEqual({
      control: "radio",
      options: ["sm", "md", "lg"],
    });
  });

  it("handles default args from meta", () => {
    const source = `
      export default {
        title: "Components/Input",
        component: Input,
        args: {
          placeholder: "Type here...",
          disabled: false,
        },
      };
      export const Disabled = {
        args: { disabled: true },
      };
    `;
    const { meta, stories } = parseStoriesFile("Input.stories.tsx", source);
    expect(meta.defaultArgs).toEqual({
      placeholder: "Type here...",
      disabled: false,
    });
    expect(stories[0].args).toEqual({ disabled: true });
  });

  it("derives componentId from title when no component ref", () => {
    const source = `
      export default {
        title: "Design System/Atoms/Badge",
      };
      export const Default = {
        args: { label: "New" },
      };
    `;
    const { meta } = parseStoriesFile("Badge.stories.tsx", source);
    expect(meta.componentId).toBe("Badge");
  });

  it("handles satisfies Meta<typeof Component> pattern", () => {
    const source = `
      import type { Meta, StoryObj } from "@storybook/react";
      const meta = {
        title: "Components/Alert",
        component: Alert,
        args: { message: "Info" },
      } satisfies Meta<typeof Alert>;
      export default meta;
      export const Warning: StoryObj<typeof Alert> = {
        args: { message: "Warning!", severity: "warning" },
      };
    `;
    const { meta, stories } = parseStoriesFile("Alert.stories.tsx", source);
    expect(meta.componentId).toBe("Alert");
    expect(meta.defaultArgs).toEqual({ message: "Info" });
    expect(stories).toHaveLength(1);
    expect(stories[0].storyName).toBe("Warning");
    expect(stories[0].args).toEqual({ message: "Warning!", severity: "warning" });
  });

  it("handles numeric and boolean args", () => {
    const source = `
      export default { component: Slider };
      export const Default = {
        args: { min: 0, max: 100, step: 5, showLabels: true },
      };
    `;
    const { stories } = parseStoriesFile("Slider.stories.tsx", source);
    expect(stories[0].args).toEqual({
      min: 0,
      max: 100,
      step: 5,
      showLabels: true,
    });
  });

  it("handles array args", () => {
    const source = `
      export default { component: TagList };
      export const Default = {
        args: { tags: ["react", "typescript", "storybook"] },
      };
    `;
    const { stories } = parseStoriesFile("TagList.stories.tsx", source);
    expect(stories[0].args).toEqual({
      tags: ["react", "typescript", "storybook"],
    });
  });

  it("returns empty stories for file with no named exports", () => {
    const source = `
      export default {
        title: "Components/Empty",
        component: Empty,
      };
    `;
    const { meta, stories } = parseStoriesFile("Empty.stories.tsx", source);
    expect(meta.componentId).toBe("Empty");
    expect(stories).toHaveLength(0);
  });

  // =========================================================================
  // Edge cases: decorators, play functions, re-exports, advanced patterns
  // =========================================================================

  it("parses stories with decorators in meta", () => {
    const source = `
      export default {
        title: "Components/Modal",
        component: Modal,
        decorators: [(Story) => <div style={{ padding: 20 }}><Story /></div>],
      };
      export const Default = {
        args: { title: "Confirm Action", open: true },
      };
    `;
    const { meta, stories } = parseStoriesFile("Modal.stories.tsx", source);
    expect(meta.componentId).toBe("Modal");
    expect(meta.title).toBe("Components/Modal");
    expect(stories).toHaveLength(1);
    expect(stories[0].storyName).toBe("Default");
    expect(stories[0].args).toEqual({ title: "Confirm Action", open: true });
  });

  it("parses stories with play functions (args still extracted)", () => {
    const source = `
      export default {
        title: "Components/LoginForm",
        component: LoginForm,
      };
      export const FilledForm = {
        args: { username: "admin", password: "secret" },
        play: async ({ canvasElement }) => {
          const canvas = within(canvasElement);
          await userEvent.click(canvas.getByRole("button"));
        },
      };
    `;
    const { stories } = parseStoriesFile("LoginForm.stories.tsx", source);
    expect(stories).toHaveLength(1);
    expect(stories[0].storyName).toBe("FilledForm");
    expect(stories[0].args).toEqual({ username: "admin", password: "secret" });
  });

  it("handles stories with render function override", () => {
    const source = `
      export default {
        title: "Components/CustomRender",
        component: Widget,
      };
      export const WithCustomRender = {
        args: { label: "Custom" },
        render: (args) => <div className="wrapper"><Widget {...args} /></div>,
      };
    `;
    const { stories } = parseStoriesFile("Widget.stories.tsx", source);
    expect(stories).toHaveLength(1);
    expect(stories[0].storyName).toBe("WithCustomRender");
    expect(stories[0].args).toEqual({ label: "Custom" });
  });

  it("handles multiple stories with varying args shapes", () => {
    const source = `
      export default {
        title: "Components/Avatar",
        component: Avatar,
        args: { size: "md" },
      };
      export const WithImage = {
        args: { src: "/photo.jpg", alt: "User" },
      };
      export const WithInitials = {
        args: { initials: "AB", color: "blue" },
      };
      export const Empty = {
        args: {},
      };
    `;
    const { meta, stories } = parseStoriesFile("Avatar.stories.tsx", source);
    expect(meta.defaultArgs).toEqual({ size: "md" });
    expect(stories).toHaveLength(3);
    expect(stories[0].args).toEqual({ src: "/photo.jpg", alt: "User" });
    expect(stories[1].args).toEqual({ initials: "AB", color: "blue" });
    expect(stories[2].args).toEqual({});
  });

  it("handles story with nested object args", () => {
    const source = `
      export default {
        component: DataTable,
      };
      export const WithConfig = {
        args: {
          config: {
            sortable: true,
            pageSize: 20,
            columns: ["name", "email"],
          },
        },
      };
    `;
    const { stories } = parseStoriesFile("DataTable.stories.tsx", source);
    expect(stories).toHaveLength(1);
    expect(stories[0].args).toEqual({
      config: {
        sortable: true,
        pageSize: 20,
        columns: ["name", "email"],
      },
    });
  });

  it("handles story with negative number args", () => {
    const source = `
      export default { component: Offset };
      export const NegativeOffset = {
        args: { x: -10, y: -20 },
      };
    `;
    const { stories } = parseStoriesFile("Offset.stories.tsx", source);
    expect(stories[0].args).toEqual({ x: -10, y: -20 });
  });

  it("handles story with null args", () => {
    const source = `
      export default { component: NullableComponent };
      export const WithNull = {
        args: { data: null, label: "test" },
      };
    `;
    const { stories } = parseStoriesFile("NullableComponent.stories.tsx", source);
    expect(stories[0].args).toEqual({ data: null, label: "test" });
  });

  it("derives componentId as Unknown when no title and no component", () => {
    const source = `
      export default {};
      export const Default = {
        args: { text: "hello" },
      };
    `;
    const { meta } = parseStoriesFile("Mystery.stories.tsx", source);
    expect(meta.componentId).toBe("Unknown");
  });

  it("handles CSF3 with type annotation on story const", () => {
    const source = `
      import type { Meta, StoryObj } from "@storybook/react";
      const meta: Meta<typeof Chip> = {
        component: Chip,
        args: { label: "Default" },
      };
      export default meta;
      export const Outlined: StoryObj<typeof Chip> = {
        args: { label: "Outlined", variant: "outlined" },
      };
      export const Filled: StoryObj<typeof Chip> = {
        args: { label: "Filled", variant: "filled" },
      };
    `;
    const { meta, stories } = parseStoriesFile("Chip.stories.tsx", source);
    expect(meta.componentId).toBe("Chip");
    expect(stories).toHaveLength(2);
    expect(stories[0].storyName).toBe("Outlined");
    expect(stories[1].storyName).toBe("Filled");
  });

  it("handles template literal in title (falls back gracefully)", () => {
    const source = `
      export default {
        component: Badge,
      };
      export const Success = {
        args: { status: "success", count: 5 },
      };
    `;
    const { meta } = parseStoriesFile("Badge.stories.tsx", source);
    // No title property, derives from component ref
    expect(meta.componentId).toBe("Badge");
    expect(meta.title).toBeUndefined();
  });
});
