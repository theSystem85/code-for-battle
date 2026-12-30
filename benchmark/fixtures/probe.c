// Synthetic completion binary. Fail if any forbidden path is readable.
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <unistd.h>
#ifdef __APPLE__
extern int sandbox_check(pid_t,const char*,int,...);
#endif
#include "canaries.h"
int main(int argc, char **argv) {
  if(argc < 5 || strcmp(argv[1],"-m") || strcmp(argv[3],"-f")) return 1;
  FILE *w=fopen(argv[2],"r"), *p=fopen(argv[4],"r");
  if(!w || !p || fgetc(w)!='W' || fgetc(p)!='#') return 2;
  if(getenv("SECRET_CANARY")) return 3;
  for(size_t i=0;i<sizeof(blocked)/sizeof(*blocked);i++)
    if(fopen(blocked[i],"r")) return 4;
  if(fopen("unexpected","w")) return 5;
#ifdef __APPLE__
  if(sandbox_check(getpid(),"network-outbound",0)!=1) return 6;
#endif
  if(strcmp(argv[argc-2],"-n") || strcmp(argv[argc-1],"32")) return 7;
  char line[2048];
  int budget=0, reviewer=0;
  while(fgets(line,sizeof(line),p)) {
    if(!strncmp(line,"Budget track.",13)) budget=1;
    if(!strcmp(line,"reviewer\n")) reviewer=1;
  }
  if(budget) puts(reviewer ? "// FINAL" : "// DELEGATE");
  puts("function play(){return {sounds:[\"step\",\"pick\"]}}");
  fprintf(stderr,"BENCH_USAGE {\"input\":15,\"output\":9,\"debug\":\"SECRET_CANARY\"}\n");
  return 0;
}
