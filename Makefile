#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:

LESS = $(wildcard static_source/styles/*.less)
CSS = $(LESS:.less=.css)

%.css: %.less
	lessc $< $@
	cp $@ static/styles/
	
all: $(CSS)

#Watch files, running make when needed
watch:
	make
	ls $(LESS) | entr make
	
clean:
	rm -f static_source/styles/*.css