#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:
.DEFAULT_GOAL := all

RELEASE?=no

#IE11 doesn't support arrow functions, hence transform-es2015-arrow-functions.
#Later --plugins override earlier --plugins.
BABEL_OPTS = --source-maps             --plugins transform-es2015-arrow-functions,transform-class-properties,transform-es2015-classes,transform-object-rest-spread,transform-es2015-spread,transform-es2015-parameters,tcomb
ifneq ($(RELEASE), no)
BABEL_OPTS += --minified --no-comments --plugins transform-es2015-arrow-functions,transform-class-properties,transform-es2015-classes,transform-object-rest-spread,transform-es2015-spread,transform-es2015-parameters,tcomb,minify-mangle-names,transform-merge-sibling-variables
#DDR 2016-12-02: Removed the transform-react-constant-elements plugin as it broke on echopay.jsx.
endif

LESSC_OPTS = --strict-math=on --strict-units=on --source-map --source-map-rootpath="file://$(PWD)/static_source/styles/"
ifneq ($(RELEASE), no)
LESSC_OPTS += --plugin=less-plugin-clean-css
endif

ALL_LESS = $(wildcard static_source/styles/*.less) $(wildcard static_source/styles/**/*.less)
INTERNAL_LESS = $(wildcard static_source/styles/_*.less)
LESS_SRC = $(filter-out $(INTERNAL_LESS),$(ALL_LESS))
CSS_DEST = $(patsubst static_source/%.less,static/%.css,$(LESS_SRC))
#Can't get --clean-css="--advanced--rounding-precision -1" working, less can't find the plugin.
static/styles/%.css: static_source/styles/%.less static_source/styles/_*.less
	@#rm -f $@ #Work around Nginx not seeing file modifications on VirtualBox.
	lessc ${LESSC_OPTS} $< $@
	@#2017-02-09 DDR: Fix yui-reset.less always compiling to be non-world-readable.
	chmod o=+r $@
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 127.000.000.001:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true #trigger local watcher
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 192.168.056.101:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true #trigger vm watcher, if it's on :101.
css: $(CSS_DEST)

ALL_HTML = $(wildcard static_source/*.html) $(wildcard static_source/**/*.html)
INTERNAL_HTML = $(wildcard static_source/_*.html)
HTML_SRC = $(filter-out $(INTERNAL_HTML),$(ALL_HTML))
HTML_DEST = $(patsubst static_source/%,static/%,$(HTML_SRC))
static/%.html: static_source/%.html static_source/_*.html
	@mkdir -p $(@D)
	@#rm -f $@
	cat $< | node compile_html.node.js $(RELEASE) > $@
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 127.000.000.001:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 192.168.056.101:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true
html: $(HTML_DEST)

ALL_JS = $(shell find static_source/scripts/*.js) $(shell find static_source/scripts/**/*.js)
JS_DEST = $(patsubst static_source/%,static/%,$(ALL_JS))
static/scripts/%.js: static_source/scripts/%.js
	@mkdir -p $(@D)
	@#rm -f $@
ifneq ($(RELEASE), no)
	@#Babel doesn't seem to be able to produce an absolute source map url. So, search and replace it is.
	babel $< --out-file $@ ${BABEL_OPTS}
	perl -pi.bak -e 's|\Q../../\E|file://$(PWD)/|g' $@.map && rm $@.map.bak
else
	@#cp is ~75x faster than babel.
	cp $< $@
endif
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 127.000.000.001:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 192.168.056.101:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true

#Compile jsx for React.
ALL_JSX = $(wildcard static_source/*.html) $(wildcard static_source/**/*.html)
JSX_DEST = $(patsubst static_source/%.jsx,static/%.js,$(ALL_JSX))
static/scripts/%.js: static_source/scripts/%.jsx
	@mkdir -p $(@D)
	@#rm -f $@
	babel $< --out-file $@ --presets react ${BABEL_OPTS}
	perl -pi.bak -e 's|\Q../../\E|file://$(PWD)/|g' $@.map && rm $@.map.bak
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 127.000.000.001:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true
	@-curl --max-time 0.01 --data "{\"file\":\"$(@)\"}" -X POST 192.168.056.101:8003/api/0.1/shouldReload >>/dev/null 2>&1 || true
js: $(JS_DEST) $(JSX_DEST)

#$(info ${CSS_DEST} ${HTML_DEST} ${JS_DEST})	
all: css js html

release-version: clean
	+make -j RELEASE=yes

dev-version: clean
	+make -j RELEASE=no

clean:
	rm -f $(CSS_DEST)
	rm -f $(patsubst %,%.map,$(CSS_DEST))
	rm -f $(JSX_DEST)
	rm -f $(patsubst %,%.map,$(JSX_DEST))
	rm -f $(JS_DEST)
	rm -f $(patsubst %,%.map,$(JS_DEST))
	rm -f $(HTML_DEST)

clean-css:
	rm -f $(CSS_DEST)
	rm -f $(patsubst %,%.map,$(CSS_DEST))

clean-js:
	rm -f $(JSX_DEST)
	rm -f $(patsubst %,%.map,$(JSX_DEST))
	rm -f $(JS_DEST)
	rm -f $(patsubst %,%.map,$(JS_DEST))

clean-html:
	rm -f $(HTML_DEST)



server:
	node patcher.node.js
	node data-server.node.js | bunyan -o short

#Watch existing files, running make when needed.
watch:
	+ls $(ALL_LESS) | entr make -j css &
	+ls $(ALL_HTML) | entr make -j html &
	+ls $(ALL_JSX) | entr make -j jsx &
	+ls $(ALL_JS) | entr make -j js &
	sleep infinity


#Watch existing files, running make when needed.
dev:
	+ls $(ALL_LESS) | entr make -j css &
	+ls $(ALL_HTML) | entr make -j html &
	+ls $(ALL_JSX) | entr make -j js &
	+ls $(ALL_JS) | entr make -j js &
	@#Only watch positive patches so that if you save the negative patch first and then the positive they are both applied.
	find patches/*.+.js | entr node patcher.node.js &
	ls data-server.node.js data-server-config.js data-server-state.node.js | entr -r node --inspect data-server.node.js | bunyan -o short &
	sleep infinity