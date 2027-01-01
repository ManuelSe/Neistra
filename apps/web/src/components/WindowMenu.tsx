import * as Menu from "@radix-ui/react-dropdown-menu";
import { PanelsTopLeft } from "lucide-react";
import { useRef, useState } from "react";
import { IconButton } from "./IconButton";
import { arrangeWindows, openWindows, resetWindows, type WindowCommands } from "./windowLayout";

export function WindowMenu() {
  const [items, setItems] = useState<WindowCommands[]>([]);
  const reveal = useRef<WindowCommands | null>(null);
  return <Menu.Root modal={false} onOpenChange={open => {
    if (open) setItems(openWindows(document));
    else setItems([]);
  }}>
    <Menu.Trigger asChild>
      <IconButton label="View windows" data-window-menu=""><PanelsTopLeft size={18} /></IconButton>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className="dropdown-content" data-window-menu="" align="end" sideOffset={5} collisionPadding={8}
        onCloseAutoFocus={event => {
          if (!reveal.current) return;
          event.preventDefault();
          reveal.current.reveal();
          reveal.current = null;
        }}>
        {items.map((item, index) => <Menu.Item key={index} className="dropdown-item"
          onSelect={() => { reveal.current = item; }}>Show {item.name}</Menu.Item>)}
        {items.length > 0 && <Menu.Separator className="dropdown-separator" />}
        <Menu.Item className="dropdown-item" disabled={!items.length}
          onSelect={() => arrangeWindows(items)}>Arrange windows</Menu.Item>
        <Menu.Item className="dropdown-item" disabled={!items.length}
          onSelect={() => items.forEach(item => item.collapse())}>Collapse windows</Menu.Item>
        <Menu.Item className="dropdown-item" disabled={!items.some(item => item.closeSafe)}
          onSelect={() => items.forEach(item => item.closeSafe?.())}>Close read-only windows</Menu.Item>
        <Menu.Item className="dropdown-item" onSelect={() => resetWindows(document)}>Reset window layout</Menu.Item>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}
