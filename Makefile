# Production is ru-spb-3. Reserve is updated only by deploy-reserve / dry-run-reserve.
PRODUCTION_HOST ?= ru-spb-3
PRODUCTION_IP ?= 138.124.76.133
RESERVE_HOST ?= ru-msk-1
RESERVE_IP ?= 91.184.245.69
REMOTE_DIR ?= /var/www/mysite
SERVER ?= $(PRODUCTION_HOST)
SSH_KEY ?= $(HOME)/.ssh/ds_ansible

PRODUCTION_SSH := ssh -i $(SSH_KEY) -o ProxyJump=monitoring-hub-vps -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=20
RESERVE_SSH := ssh -i $(SSH_KEY) -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10

ifeq ($(SERVER),$(PRODUCTION_HOST))
SSH := $(PRODUCTION_SSH)
SSH_TARGET := root@$(PRODUCTION_IP)
else ifeq ($(SERVER),$(RESERVE_HOST))
SSH := $(RESERVE_SSH)
SSH_TARGET := root@$(RESERVE_IP)
else
$(error SERVER must be $(PRODUCTION_HOST) or $(RESERVE_HOST))
endif

RSYNC = rsync -avz --delete -e "$(SSH)"
RSYNC_EXCLUDES = \
	--exclude .git \
	--exclude .github \
	--exclude .gitignore \
	--exclude Makefile \
	--exclude README.md

.PHONY: guard dry-run dry-run-reserve deploy deploy-reserve check check-alias

guard:
	@test -f index.html || (echo "index.html not found. Run make from repo root"; exit 1)
	@test -f en/index.html || (echo "en/index.html not found. Run make from repo root"; exit 1)
	@test -f sitemap.xml || (echo "sitemap.xml not found. Run make from repo root"; exit 1)
	@test -d help || (echo "help directory not found. Run make from repo root"; exit 1)

dry-run: guard
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make dry-run reads $(PRODUCTION_HOST) only. Use make dry-run-reserve for $(RESERVE_HOST)."; exit 1)
	$(RSYNC) --dry-run ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)

dry-run-reserve: SSH := $(RESERVE_SSH)
dry-run-reserve: SSH_TARGET := root@$(RESERVE_IP)
dry-run-reserve: guard
	$(RSYNC) --dry-run ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)

deploy: guard
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make deploy updates $(PRODUCTION_HOST) only. Use make deploy-reserve for $(RESERVE_HOST)."; exit 1)
	@test "$(DEPLOY_CONFIRM)" = "1" || (echo "Refusing to deploy. Run make dry-run, review the file list, then make deploy DEPLOY_CONFIRM=1."; exit 1)
	$(RSYNC) --dry-run ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)
	$(RSYNC) ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)
	$(SSH) $(SSH_TARGET) 'chown -R www-data:www-data $(REMOTE_DIR) && find $(REMOTE_DIR) -type d -exec chmod 755 {} \; && find $(REMOTE_DIR) -type f -exec chmod 644 {} \;'

deploy-reserve: SSH := $(RESERVE_SSH)
deploy-reserve: SSH_TARGET := root@$(RESERVE_IP)
deploy-reserve: guard
	@test "$(DEPLOY_CONFIRM)" = "1" || (echo "Refusing to deploy $(RESERVE_HOST). Run make dry-run-reserve, review the file list, then make deploy-reserve DEPLOY_CONFIRM=1."; exit 1)
	$(RSYNC) --dry-run ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)
	$(RSYNC) ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)
	$(SSH) $(SSH_TARGET) 'chown -R www-data:www-data $(REMOTE_DIR) && find $(REMOTE_DIR) -type d -exec chmod 755 {} \; && find $(REMOTE_DIR) -type f -exec chmod 644 {} \;'

check:
	curl -I https://vpn-for-friends.com/
	curl -I https://vpn-for-friends.com/en/
	curl -I https://vpn-for-friends.com/en/buy/
	curl -I https://vpn-for-friends.com/help/
	curl -I https://vpn-for-friends.com/sitemap.xml

check-alias:
	curl -fsSI https://vff.friends-connect.com/
	curl -fsSI https://vff.friends-connect.com/en/
	curl -fsSI https://vff.friends-connect.com/help/
	curl -fsSI https://vff.friends-connect.com/en/help/
	curl -fsSI https://vff.friends-connect.com/account
