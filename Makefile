# C64 Workshop — Makefile (Docker Compose stack + container build/test)

TSC         := ./node_modules/typescript/bin/tsc --build
LEZER       := ./node_modules/.bin/lezer-generator
TMP         := ./tmp/dist
PORT        ?= $(or $(PASEO_PORT),8000)
SERVER_PORT ?= $(or $(PASEO_PORT),3009)

# Detect container or CI execution; host invocations delegate to the devbox container.
IN_CONTAINER := $(or $(wildcard /.dockerenv),$(wildcard /run/.containerenv),$(CI),$(C64WS_IN_CONTAINER))

ifeq ($(IN_CONTAINER),)
GH_PACKAGES_USER ?= theclue
NODE_AUTH_TOKEN  ?= $(shell gh auth token --user $(GH_PACKAGES_USER) 2>/dev/null || gh auth token 2>/dev/null)
export NODE_AUTH_TOKEN
endif

COMPOSE := docker compose
DEVBOX  := $(COMPOSE) --profile tools run --rm devbox

# Colours
BLUE   := \033[1;34m
GREEN  := \033[1;32m
NC     := \033[0m

.DEFAULT_GOAL := help

.PHONY: all help \
        up down stop restart logs ps shell devbox docker-build _ensure-image _endpoints \
        deps submodules hooks vendor-assets \
        build buildgrammars watchgrammars buildtsc prepare distro clean distclean \
        dev tsweb serve server \
        typecheck lint test test-cli test-platforms test-worker test-extension

all: build ## Build the platform

help: ## Show available targets
	@printf "\n  $(BLUE)C64 Workshop$(NC) — Containerized Build & Dev Stack\n"
	@printf "  ──────────────────────────────────────────────\n\n"
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'
	@printf "\n  Variables: PORT=$(PORT)  SERVER_PORT=$(SERVER_PORT)\n\n"

# ── Docker Compose Stack (Host) ──────────────────────────────

_ensure-image:
	@if ! docker image inspect c64workshop:dev >/dev/null 2>&1; then \
		$(COMPOSE) --profile tools build devbox; \
	fi

docker-build: ## Build or rebuild the Docker image (c64workshop:dev)
	@$(COMPOSE) --profile tools build devbox

up: submodules ## Start the containerized stack (web IDE on :8000 + tool server on :3009)
	@$(COMPOSE) up -d --build --remove-orphans server web
	@$(MAKE) --no-print-directory _endpoints

down: ## Stop and remove stack containers
	@$(COMPOSE) down --remove-orphans

stop: down ## Alias for down

restart: down up ## Restart the containerized stack

logs: ## Follow container logs (web + server)
	@$(COMPOSE) logs -f web server

ps: ## Show container status
	@$(COMPOSE) ps

shell: _ensure-image ## Open an interactive shell inside the devbox container
	@$(DEVBOX) /bin/bash

devbox: shell ## Alias for shell

_endpoints:
	@printf "\n"
	@printf "  ╔══════════════════════════════════════════════════════════╗\n"
	@printf "  ║  C64 Workshop — Docker stack running                     ║\n"
	@printf "  ╠══════════════════════════════════════════════════════════╣\n"
	@printf "  ║  http://localhost:%-5s →  C64 Workshop Web IDE          ║\n" "$(PORT)"
	@printf "  ║  http://localhost:%-5s →  C64 Backend Tool Server       ║\n" "$(SERVER_PORT)"
	@printf "  ╚══════════════════════════════════════════════════════════╝\n"
	@printf "\n"

# ── Host-side git helpers ────────────────────────────────────

hooks: ## Configure repo-local git hooks (.githooks/)
	@if git rev-parse --git-dir >/dev/null 2>&1; then \
		git config core.hooksPath .githooks; \
	fi

submodules: ## Initialize and update git submodules if needed
	@if git rev-parse --git-dir >/dev/null 2>&1 && git submodule status --recursive 2>/dev/null | grep -q '^[-+]'; then \
		echo "Running \`git submodule update --init --recursive\`"; \
		git submodule update --init --recursive; \
	fi

# ── Build, Run & Test (Host -> Container delegation) ─────────

ifeq ($(IN_CONTAINER),)

deps: submodules hooks _ensure-image ## Initialize submodules, git hooks, and container npm dependencies
	@$(DEVBOX) true

build: submodules hooks _ensure-image ## Full build inside the container (grammars, TypeScript, bundles, vendor assets)
	@$(DEVBOX) make prepare

prepare: build ## Alias used by npm run build

buildtsc: submodules _ensure-image ## Compile grammars, TypeScript, doctools, and esbuild bundles in container
	@$(DEVBOX) make buildtsc

buildgrammars: _ensure-image ## Compile Lezer parser grammars into gen/parser/
	@$(DEVBOX) make buildgrammars

distro: build ## Package static distribution into tmp/dist/
	rm -fr $(TMP) && mkdir -p $(TMP)
	git archive HEAD | tar x -C $(TMP)
	cp -rp gen $(TMP)
	cp -rp tss $(TMP)
	rm -fr $(TMP)/doc $(TMP)/scripts $(TMP)/test* $(TMP)/tools $(TMP)/extension $(TMP)/.[a-z]* $(TMP)/ts*.json

dev: up ## Start the containerized development stack (alias for up)

tsweb: up ## Legacy alias for up

serve: up ## Alias for up

server: ## Start the backend tool server container on :3009
	@$(COMPOSE) up -d --build server

typecheck: _ensure-image ## Run TypeScript typecheck in container
	@$(DEVBOX) make typecheck

lint: typecheck ## Alias for typecheck

test: _ensure-image ## Run the Node/Mocha test suite in container
	@$(DEVBOX) make test

test-cli: _ensure-image ## Run 8bws CLI tests in container
	@$(DEVBOX) make test-cli

test-platforms: _ensure-image ## Run C64 platform emulation tests in container
	@$(DEVBOX) make test-platforms

test-worker: _ensure-image ## Run worker toolchain compilation tests in container
	@$(DEVBOX) make test-worker

test-extension: _ensure-image ## Build and test the VS Code extension in container
	@$(DEVBOX) make test-extension

clean: ## Remove generated build artifacts (gen/, tmp/dist/, server-root/)
	rm -rf ./gen $(TMP) ./server-root

distclean: down clean ## Stop containers, remove volumes and all generated artifacts
	@$(COMPOSE) down -v --remove-orphans

else

# ── In-Container Execution (or CI=true) ──────────────────────

deps: node_modules

node_modules: package.json
	npm install
	@touch node_modules

vendor-assets: node_modules
	cp node_modules/jquery/dist/jquery.min.js ./jquery/
	cp -r node_modules/bootstrap/dist/* ./bootstrap/
	cp node_modules/bootstrap-tourist/*.css node_modules/bootstrap-tourist/*.js ./lib/
	cp gif.js/dist/* ./lib/

buildgrammars: node_modules
	mkdir -p gen/parser
	$(LEZER) src/parser/lang-6502.grammar -o gen/parser/lang-6502.grammar.js
	$(LEZER) src/parser/lang-z80.grammar -o gen/parser/lang-z80.grammar.js

watchgrammars:
	@while true; do \
		if [ src/parser/lang-6502.grammar -nt gen/parser/lang-6502.grammar.js ] || [ src/parser/lang-z80.grammar -nt gen/parser/lang-z80.grammar.js ]; then \
			$(MAKE) --no-print-directory buildgrammars; \
		fi; \
		sleep 1; \
	done

buildtsc:
	npm run esbuild-clean
	$(MAKE) buildgrammars
	npm run tsbuild
	npm run doctools
	npm run esbuild

prepare: buildtsc vendor-assets hooks

build: prepare

distro: buildtsc
	rm -fr $(TMP) && mkdir -p $(TMP)
	git archive HEAD | tar x -C $(TMP)
	cp -rp gen $(TMP)
	cp -rp tss $(TMP)
	rm -fr $(TMP)/doc $(TMP)/scripts $(TMP)/test* $(TMP)/tools $(TMP)/extension $(TMP)/.[a-z]* $(TMP)/ts*.json

dev: tsweb

tsweb: vendor-assets buildgrammars
	@if [ ! -f gen/ui.js ] || [ ! -f gen/worker/bundle.js ]; then \
		printf "  $(BLUE)[dev]$(NC) Initial bundle missing — running initial build...\n"; \
		npm run tsbuild && npm run doctools && npm run esbuild; \
	fi
	@printf "  $(BLUE)[dev]$(NC) Starting watchers and HTTP server on port $(PORT)...\n"
	@trap 'kill 0' EXIT INT TERM; \
	$(TSC) -w --preserveWatchOutput & \
	$(MAKE) --no-print-directory watchgrammars & \
	npm run --silent esbuild -- worker --watch & \
	npm run --silent esbuild -- ui --watch & \
	PORT=$(PORT) python3 scripts/serveit.py 2>/dev/null & \
	wait

serve: vendor-assets
	@PORT=$(PORT) python3 scripts/serveit.py

server: node_modules
	SERVER_PORT=$(SERVER_PORT) npm run server

typecheck: buildgrammars
	npm run tslint

lint: typecheck

test: buildgrammars
	npm test

test-cli: buildgrammars
	npm run tsbuild
	npm run test-cli

test-platforms: buildgrammars
	npm run tsbuild
	npm run test-platforms

test-worker: buildgrammars
	npm run tsbuild
	npm run test-worker

test-extension: node_modules
	npm run test-extension

clean:
	npm run esbuild-clean
	rm -rf $(TMP) ./server-root

endif
