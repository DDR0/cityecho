#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:
.DEFAULT_GOAL := all

LESS = $(wildcard static_source/styles/*.less)
CSS = $(patsubst static_source/%.less,static/%.css,$(LESS))
static/styles/%.css: static_source/styles/%.less static_source/styles/base.less static_source/styles/header.less
	lessc --source-map $< $@

HTML_SRC = $(wildcard static_source/*.html)
HTML_DEST = $(patsubst static_source/%,static/%,$(HTML_SRC))
static/%.html: static_source/%.html static_source/head_fields.frag.html static_source/header.frag.html
	./compile_html.sh $< > $@

#This stops CSS and HTML from running unless you specify 'make all' explicitly.
JS = static/scripts
static/scripts: static_source/scripts
	ln -s ../$< $@


#$(info ${CSS} ${HTML_DEST} ${JS})	
all: $(CSS) $(HTML_DEST) $(JS)


#Watch existing files, running make when needed.
watch:
	make
	ls $(LESS) | entr make &
	ls $(HTML_SRC) | entr make &
	sleep infinity
	
clean:
	rm -f static/styles/*.css
	rm -f static/styles/*.css.map
	rm -f static/*.html
	rm -rf static/scripts