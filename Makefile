BEEBASM ?= beebasm
ASSETS = $(wildcard assets/*.txt)

beeboom.ssd: $(wildcard src/*) build/.assets build/readme.txt
	$(BEEBASM) -i src/beeboom.6502 -do $@ -opt 3 -title BeeBooM -labels build/labels.txt -d

build/.assets: tools/mkassets.py $(ASSETS)
	python3 tools/mkassets.py
	touch $@

build/readme.txt: src/readme.txt
	mkdir -p build && cp $< $@

test: beeboom.ssd
	npm test

clean:
	rm -rf build beeboom.ssd
.PHONY: test clean
.DELETE_ON_ERROR:
