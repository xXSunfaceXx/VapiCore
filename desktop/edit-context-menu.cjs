// Native edit roles operate on the focused field without exposing clipboard data
// or a general editing IPC to the renderer.
function attachEditContextMenu(window, Menu, documentUrl) {
  const contents = window.webContents;
  let activeMenu = null;
  const close = () => {
    const menu = activeMenu;
    activeMenu = null;
    if (menu) {
      if (window.isDestroyed()) menu.closePopup();
      else menu.closePopup(window);
    }
  };
  const open = (_event, params) => {
    if (
      window.isDestroyed() ||
      contents.isDestroyed() ||
      contents.getURL() !== documentUrl ||
      params.frame !== contents.mainFrame
    )
      return;
    const editable = params.isEditable === true;
    const flags = params.editFlags;
    if (!editable && !flags.canCopy) return;
    const secret = params.formControlType === "input-password";
    const action = (role, enabled) => ({ role, enabled: enabled === true });
    const template = [
      ...(editable
        ? [action("undo", flags.canUndo), action("redo", flags.canRedo), { type: "separator" }]
        : []),
      ...(editable ? [action("cut", !secret && flags.canCut)] : []),
      action("copy", !secret && flags.canCopy),
      ...(editable ? [action("paste", flags.canPaste), action("delete", flags.canDelete)] : []),
      { type: "separator" },
      action("selectAll", flags.canSelectAll)
    ];
    close();
    const menu = Menu.buildFromTemplate(template);
    activeMenu = menu;
    menu.popup({
      window,
      callback: () => {
        if (activeMenu === menu) activeMenu = null;
      }
    });
  };
  contents.on("context-menu", open);
  contents.on("did-start-navigation", close);
  window.once("closed", () => {
    close();
    contents.removeListener("context-menu", open);
    contents.removeListener("did-start-navigation", close);
  });
}

module.exports = { attachEditContextMenu };
