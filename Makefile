# Production is ru-spb-3. deploy-reserve updates the old site at /var/www/mysite.
# The new site is deploy-alias on production and deploy-alias-reserve on ru-msk-1.
PRODUCTION_HOST ?= ru-spb-3
PRODUCTION_IP ?= 138.124.76.133
RESERVE_HOST ?= ru-msk-1
RESERVE_IP ?= 91.184.245.69
REMOTE_DIR ?= /var/www/mysite
ALIAS_DIR ?= /var/www/vff-landing
BUILD_DIR ?= build/vff.friends-connect.com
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

RSYNC_UPDATE = rsync -avz -e "$(SSH)"
RSYNC_ALIAS = rsync -avz --checksum -e "$(SSH)"
RSYNC = $(RSYNC_UPDATE) --delete
RSYNC_EXCLUDES = \
	--exclude .git \
	--exclude .github \
	--exclude .gitignore \
	--exclude Makefile \
	--exclude README.md \
	--exclude build/ \
	--exclude tools/ \
	--exclude tests/ \
	--exclude googlee4b3a31f9a174794.html

ifeq ($(REMOTE_DIR),/var/www/mysite)
else
$(error REMOTE_DIR is fixed at /var/www/mysite. The new site is make deploy-alias.)
endif
ifeq ($(ALIAS_DIR),/var/www/vff-landing)
else
$(error ALIAS_DIR is fixed at /var/www/vff-landing.)
endif

.PHONY: guard build-alias dry-run dry-run-reserve dry-run-alias dry-run-alias-reserve dry-run-alias-both deploy deploy-reserve deploy-alias deploy-alias-reserve check check-alias check-seo check-attribution

guard:
	@test -f index.html || (echo "index.html not found. Run make from repo root"; exit 1)
	@test -f en/index.html || (echo "en/index.html not found. Run make from repo root"; exit 1)
	@test -f sitemap.xml || (echo "sitemap.xml not found. Run make from repo root"; exit 1)
	@test -d help || (echo "help directory not found. Run make from repo root"; exit 1)

build-alias: guard
	python3 tools/build_alias_site.py --source . --output $(BUILD_DIR)

check-attribution:
	node --test tests/test_attribution.mjs

check-seo: check-attribution
	python3 -m unittest tests.test_alias_seo -v

dry-run: guard
	@test "$(REMOTE_DIR)" = "/var/www/mysite" || (echo "make dry-run reads /var/www/mysite only."; exit 1)
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make dry-run reads $(PRODUCTION_HOST) only. Use make dry-run-reserve for $(RESERVE_HOST)."; exit 1)
	$(RSYNC) --dry-run ./ $(SSH_TARGET):/var/www/mysite/ $(RSYNC_EXCLUDES)

dry-run-alias: build-alias
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make dry-run-alias reads production only."; exit 1)
	@test "$(ALIAS_DIR)" = "/var/www/vff-landing" || (echo "ALIAS_DIR must stay /var/www/vff-landing."; exit 1)
	$(RSYNC_ALIAS) --dry-run $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/

dry-run-reserve: SSH := $(RESERVE_SSH)
dry-run-reserve: SSH_TARGET := root@$(RESERVE_IP)
dry-run-reserve: guard
	$(RSYNC) --dry-run ./ $(SSH_TARGET):$(REMOTE_DIR)/ $(RSYNC_EXCLUDES)

deploy: guard
	@test "$(REMOTE_DIR)" = "/var/www/mysite" || (echo "make deploy updates /var/www/mysite only. Use make deploy-alias for the new site."; exit 1)
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make deploy updates $(PRODUCTION_HOST) only. Use make deploy-reserve for $(RESERVE_HOST)."; exit 1)
	@test "$(DEPLOY_CONFIRM)" = "1" || (echo "Refusing to deploy. Run make dry-run, review the file list, then make deploy DEPLOY_CONFIRM=1."; exit 1)
	$(RSYNC) --dry-run ./ $(SSH_TARGET):/var/www/mysite/ $(RSYNC_EXCLUDES)
	$(RSYNC) ./ $(SSH_TARGET):/var/www/mysite/ $(RSYNC_EXCLUDES)
	$(SSH) $(SSH_TARGET) 'dest=/var/www/mysite; test "$$dest" = /var/www/mysite; test "$$dest" != /var/www/vff-landing; chown -R www-data:www-data "$$dest" && find "$$dest" -type d -exec chmod 755 {} \; && find "$$dest" -type f -exec chmod 644 {} \;'

deploy-alias: build-alias
	@test "$(SERVER)" = "$(PRODUCTION_HOST)" || (echo "make deploy-alias updates production only."; exit 1)
	@test "$(ALIAS_DIR)" = "/var/www/vff-landing" || (echo "ALIAS_DIR must stay /var/www/vff-landing."; exit 1)
	@test "$(DEPLOY_CONFIRM)" = "1" || (echo "Refusing to deploy the new site. Run make dry-run-alias, then make deploy-alias DEPLOY_CONFIRM=1."; exit 1)
	$(RSYNC_ALIAS) --dry-run $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/
	$(RSYNC_ALIAS) $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/
	$(SSH) $(SSH_TARGET) 'dest=/var/www/vff-landing; test "$$dest" = /var/www/vff-landing; test "$$dest" != /var/www/mysite; chown -R www-data:www-data "$$dest" && find "$$dest" -type d -exec chmod 755 {} \; && find "$$dest" -type f -exec chmod 644 {} \;'

dry-run-alias-reserve: SSH := $(RESERVE_SSH)
dry-run-alias-reserve: SSH_TARGET := root@$(RESERVE_IP)
dry-run-alias-reserve: build-alias
	@test "$(ALIAS_DIR)" = "/var/www/vff-landing" || (echo "ALIAS_DIR must stay /var/www/vff-landing."; exit 1)
	@test "$(REMOTE_DIR)" = "/var/www/mysite" || (echo "REMOTE_DIR must stay /var/www/mysite."; exit 1)
	$(RSYNC_ALIAS) --dry-run $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/

dry-run-alias-both: dry-run-alias dry-run-alias-reserve

deploy-alias-reserve: SSH := $(RESERVE_SSH)
deploy-alias-reserve: SSH_TARGET := root@$(RESERVE_IP)
deploy-alias-reserve: build-alias
	@test "$(ALIAS_DIR)" = "/var/www/vff-landing" || (echo "ALIAS_DIR must stay /var/www/vff-landing."; exit 1)
	@test "$(REMOTE_DIR)" = "/var/www/mysite" || (echo "REMOTE_DIR must stay /var/www/mysite."; exit 1)
	@test "$(DEPLOY_CONFIRM)" = "1" || (echo "Refusing to deploy the new site on $(RESERVE_HOST). Run make dry-run-alias-reserve, then make deploy-alias-reserve DEPLOY_CONFIRM=1."; exit 1)
	$(RSYNC_ALIAS) --dry-run $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/
	$(RSYNC_ALIAS) $(BUILD_DIR)/ $(SSH_TARGET):/var/www/vff-landing/
	$(SSH) $(SSH_TARGET) 'dest=/var/www/vff-landing; test "$$dest" = /var/www/vff-landing; test "$$dest" != /var/www/mysite; chown -R www-data:www-data "$$dest" && find "$$dest" -type d -exec chmod 755 {} \; && find "$$dest" -type f -exec chmod 644 {} \;'

deploy-reserve: SSH := $(RESERVE_SSH)
deploy-reserve: SSH_TARGET := root@$(RESERVE_IP)
deploy-reserve: guard
	@test "$(REMOTE_DIR)" = "/var/www/mysite" || (echo "reserve deploy stays on /var/www/mysite"; exit 1)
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
