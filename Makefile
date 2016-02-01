#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:
.DEFAULT_GOAL := all

LESS = $(wildcard static_source/styles/*.less)
CSS = $(patsubst static_source/%.less,static/%.css,$(LESS))
static/styles/%.css: static_source/styles/%.less static_source/styles/base.less static_source/styles/header.less
	lessc $< $@

HTML = $(patsubst static_source/%,static/%,$(wildcard static_source/*.html))
static/%.html: static_source/%.html
	ln -s ../$< $@

#This stops CSS and HTML from running unless you specify 'make all' explicitly.
JS = static/scripts
static/scripts: static_source/scripts
	ln -s ../$< $@


#$(info ${CSS} ${HTML} ${JS})	
all: $(CSS) $(HTML) $(JS)


#Watch files, running make when needed
watch:
	make
	ls $(LESS) | entr make &
	
	#Shell Magic™. On EXIT of make (ctrl-c), read the process groups of all spawned jobs (any line ending with &) and call kill to stop those process groups. (Only some shells seem to do this.)
	trap 'jobs -p | xargs kill' EXIT
	sleep infinity
	
clean:
	rm -f static/styles/*.css
	rm -f static/*.html
	rm -rf static/scripts