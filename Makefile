#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:

LESS = $(wildcard styles/*.less)
CSS = $(LESS:.less=.css)

%.css: %.less
	lessc $< $@
	
all: $(CSS)

#Watch files, running make when needed
watch:
	echo $(LESS) | entr make
	
clean:
	rm -f styles/*.css