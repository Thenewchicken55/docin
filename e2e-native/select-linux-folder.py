import json
import os
import subprocess
import sys
import time
from itertools import islice

import pyatspi


def descendants(node):
    if node.getState().contains(pyatspi.STATE_DEFUNCT):
        return
    yield node
    for child in node:
        if child is not None:
            yield from descendants(child)


def wait_for(find, description, root=None):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        matches = find()
        if len(matches) > 1:
            raise RuntimeError(f"Ambiguous {description}: {len(matches)} matches")
        if matches:
            return matches[0]
        time.sleep(0.1)
    controls = [
        {
            "role": node.getRoleName(),
            "name": node.name,
            "states": [str(state) for state in node.getState().getStates()],
            "text": node.queryText().getText(0, -1)
            if node.getState().contains(pyatspi.STATE_EDITABLE) else None,
        }
        for node in islice(descendants(root if root is not None else desktop), 200)
        if node.getRole() == pyatspi.ROLE_PUSH_BUTTON
        or node.getState().contains(pyatspi.STATE_EDITABLE)
    ]
    raise RuntimeError(f"Timed out waiting for {description}; native controls: {controls!r}")


destination = os.path.realpath(sys.argv[1])
if not os.path.isdir(destination):
    raise RuntimeError("The synthetic destination must already exist")
if os.listdir(destination):
    raise RuntimeError("The synthetic destination must be empty")

desktop = pyatspi.Registry.getDesktop(0)
dialog = wait_for(
    lambda: [
        window
        for application in desktop
        for window in application
        if window.getRole() == pyatspi.ROLE_FILE_CHOOSER
        and window.getState().contains(pyatspi.STATE_SHOWING)
    ],
    "the native file chooser",
)


def select_buttons():
    return [
        node for node in descendants(dialog)
        if node.getRole() == pyatspi.ROLE_PUSH_BUTTON
        and node.name in ("Select", "_Select")
        and node.getState().contains(pyatspi.STATE_SENSITIVE)
        and node.getState().contains(pyatspi.STATE_SHOWING)
    ]


# A fresh GTK Recent view has no current folder for the location entry to resolve.
wait_for(select_buttons, "the native Home folder to finish loading", dialog)
subprocess.run(["xdotool", "key", "--clearmodifiers", "ctrl+l"], check=True)
entry = wait_for(
    lambda: [
        node for node in descendants(dialog)
        if node.getState().contains(pyatspi.STATE_EDITABLE)
        and node.getState().contains(pyatspi.STATE_FOCUSED)
    ],
    "the focused native location entry",
    dialog,
)
if not entry.queryEditableText().setTextContents(destination):
    raise RuntimeError("The native location entry rejected the synthetic path")
actual = entry.queryText().getText(0, -1)
if actual != destination:
    raise RuntimeError(f"Native location verification failed: {actual!r}")
if not entry.queryAction().doAction(0):
    raise RuntimeError("The native location activation was rejected")


def selection_ready():
    if os.path.isfile(os.path.join(destination, "project.json")):
        return ["saved"]
    return select_buttons()


selection = wait_for(selection_ready, "native location acceptance or enabled Select", dialog)
action = "native location activation"
if not isinstance(selection, str):
    if not selection.queryAction().doAction(0):
        raise RuntimeError("The native Select action was rejected")
    action = "native Select"
print(json.dumps({"verifiedDestination": actual, "action": action}))
