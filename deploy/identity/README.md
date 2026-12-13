# Identity stack (Authentik)

Authentik is the homelab's "Active Directory": one account per person, groups that
decide what they can use, and single sign-on into every app. Tailscale stays the outer
wall (which devices can reach which ports); Authentik decides what a person can do.

Design: see the "Homelab accounts and access control design" doc in the Cortex project.

## 1. Start it

```bash
cd deploy/identity
cp .env.example .env            # fill in secrets, TS_AUTHKEY, AUTHENTIK_BASE_URL
mkdir -p data && docker compose --env-file .env up -d
```

Open `https://auth.<tailnet>.ts.net/if/flow/initial-setup/` and create the admin
account (`akadmin`). Then, in your own user settings, add a passkey or TOTP.

## 2. Groups

Directory > Groups, create:

| Group | Gets |
|---|---|
| `lab-admins` | Everything, incl. Cortex Homelab controls, Grafana admin, n8n, *arr, Pi-hole |
| `family` | Nextcloud, Jellyfin, Immich, Cortex dashboard |
| `media` | Jellyfin |
| `photos` | Immich |
| `files` | Nextcloud |
| `files-<share>` | One Nextcloud group folder each (e.g. `files-family`) |
| `guests` | Jellyfin, with an account expiry |

Add people via Directory > Users > "Create recovery link" or an Enrollment invitation,
so they set their own password/passkey. Enforce MFA in the default authentication flow
(Flows > default-authentication-flow > MFA validation stage: "Force").

## 3. Tailscale ACL (admin console > Access controls)

Only you reach admin ports; everyone else reaches only HTTPS app front doors.

```jsonc
{
  "tagOwners": { "tag:identity": ["autogroup:admin"], "tag:homelab": ["autogroup:admin"] },
  "grants": [
    { "src": ["autogroup:admin"], "dst": ["tag:homelab", "tag:identity"], "ip": ["*"] },
    { "src": ["autogroup:member"], "dst": ["tag:identity"], "ip": ["tcp:443"] },
    // App front doors people may use (adjust when apps move behind HTTPS)
    { "src": ["autogroup:member"], "dst": ["tag:homelab"], "ip": ["tcp:443", "tcp:8096", "tcp:8081", "tcp:2283"] }
  ]
}
```

Postgres (5432), the Cortex API (4000), deploy listener (9092), webhook (9090), n8n
and cAdvisor stay reachable only by admins.

## 4. Connect apps

In Applications > Applications, "Create with provider" for each. Bind each application
to the groups that may use it (Policy/Group/User bindings) — unbound users are denied.

| App | Provider | Notes |
|---|---|---|
| Immich | OAuth2/OIDC | Immich Admin > Settings > OAuth. Redirect URIs: `app.immich:///oauth-callback`, `https://<immich>/auth/login`, `https://<immich>/user-settings`. Bind `photos`, `family`. |
| Nextcloud | OAuth2/OIDC | Install `user_oidc`; enable group provisioning. Install Group Folders and give each `files-*` group its folder. Bind `files`, `family`. |
| Grafana | OAuth2/OIDC | `GF_AUTH_GENERIC_OAUTH_*`; role attribute path: `contains(groups, 'lab-admins') && 'Admin' \|\| 'Viewer'`. |
| Jellyfin | LDAP | Add an LDAP provider + outpost (`ghcr.io/goauthentik/ldap`, same tag). Jellyfin LDAP-Auth plugin: user filter `(memberOf=cn=media,ou=groups,dc=ldap,dc=goauthentik,dc=io)` plus `family`; admin filter `lab-admins`. LDAP works on TVs and phone apps. |
| n8n, *arr, qBittorrent, Prometheus, cAdvisor, Pi-hole | Proxy (forward auth) | Bind `lab-admins` only. |
| Cortex | OAuth2/OIDC | Next step in code: Cortex will trust Authentik tokens and map `lab-admins` to admin. Until then use `CORTEX_ADMIN_EMAILS` / `CORTEX_ALLOWED_EMAILS`. |

## 5. Removing someone

Deactivate the user in Authentik (or remove a group). SSO apps lose access at next
sign-in; for Cortex also remove them from `CORTEX_ALLOWED_EMAILS` until Cortex uses OIDC.

## Upgrades

Bump `AUTHENTIK_TAG` one minor at a time and read the release notes
(https://docs.goauthentik.io/docs/install-config/upgrade). Outposts must use the same tag.
