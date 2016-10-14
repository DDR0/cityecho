#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:
.DEFAULT_GOAL := all

ALL_LESS = $(wildcard static_source/styles/*.less)
INTERNAL_LESS = $(wildcard static_source/styles/_*.less)
LESS_SRC = $(filter-out $(INTERNAL_LESS),$(ALL_LESS))
CSS_DEST = $(patsubst static_source/%.less,static/%.css,$(LESS_SRC))
static/styles/%.css: static_source/styles/%.less static_source/styles/_*.less
	#Can't get --clean-css="--advanced--rounding-precision -1" working, less can't find the plugin.
	lessc --strict-math=on --strict-units=on --source-map $< $@
css: $(CSS_DEST)

ALL_HTML = $(wildcard static_source/*.html)
INTERNAL_HTML = $(wildcard static_source/_*.html)
HTML_SRC = $(filter-out $(INTERNAL_HTML),$(ALL_HTML))
HTML_DEST = $(patsubst static_source/%,static/%,$(HTML_SRC))
static/%.html: static_source/%.html static_source/_*.html
	cat $< | nodejs compile_html.node.js > $@
html: $(HTML_DEST)

#This stops CSS_DEST and HTML from running unless you specify 'make all' explicitly.
JS = static/scripts
static/scripts: static_source/scripts
	ln -s ../$< $@
js: $(JS)


#$(info ${CSS_DEST} ${HTML_DEST} ${JS})	
all: css js html


#Watch existing files, running make when needed.
watch:
	make -j4 || true;
	nodejs patcher.node.js || true;
	ls $(ALL_LESS) | entr make css -j4 &
	ls $(ALL_HTML) | entr make html -j4 &
	find patches/*.+.js | entr nodejs patcher.node.js & #Only watch positive patches so that if you save the negative patch first and then the positive they are both applied.
	ls data-server.node.js data-server-config.js | entr -r nodejs data-server.node.js | bunyan -o short &
	sleep infinity
	
clean:
	rm -f static/styles/*.css
	rm -f static/*.html
	rm -rf static/scripts