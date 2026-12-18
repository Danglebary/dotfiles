# Machines

- **My home server and my gaming PC each run the NixOS configuration in a repository of their own, and both checkouts stand on homelab-hl15.** homelab-hl15, the home server, runs `github.com/Danglebary/homelab`, checked out at `/opt/homelab`. inference-7900xtx, the gaming PC serving local models, runs `github.com/Danglebary/inference-7900xtx`, checked out at `/home/admin/projects/inference-7900xtx` and deployed from homelab-hl15. Each repository's `AGENTS.md` says how a change to it is built and rolled out.
