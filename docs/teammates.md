# Named teammate ownership

Relay reads the current owner from the latest authorized GitHub snapshot. Add one exact label such as `agent-owner:dot` to the issue or pull request in GitHub. On handoff, replace the previous owner label. Multiple owner labels are shown as a conflict. An unknown key is shown as unrecognized until a matching teammate profile is available.

Backlog and Delivery board support an Assigned teammate filter that combines with repository and product scope. The issue drawer shows the source labels. Teammate activity lists current assignments alongside recorded attribution and source events. GitHub author and assignee, AI attribution labels such as `agent:codex`, and the current teammate owner retain separate fields. Changing ownership never changes the issue's author, GitHub assignees, or history.

The signed-in roster ships with Huddle, Forge, Beacon, Switchboard, Compass, Sentinel, Dot, Dispatch, Gauge, Flow, and Aegis. The profile images are bundled static assets based on the concepts recorded in [issue #13](https://github.com/thanksother1234-create/relay-engineering/issues/13). Profiles without a submitted asset display initials. The public demo uses fictional profiles.

On **Teammate activity → Team**, expand **Customize teammates on this device** to personalize a name, role, or initials or add a future label ID. For example, a profile with ID `docs-lead` matches `agent-owner:docs-lead`. Relay stores these display preferences in this browser under the signed-in workspace's user ID. They are device-local and do not travel with the account. GitHub label access and workspace visibility continue to follow the existing authorization and snapshot refresh flow.

This feature needs no schema migration or additional GitHub App permissions. A rollback can redeploy the previous app revision. Existing GitHub labels and browser preferences remain intact.
