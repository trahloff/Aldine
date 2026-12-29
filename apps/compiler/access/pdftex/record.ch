% SPDX-License-Identifier: GPL-2.0-or-later
% What pdfTeX's tex.web calls to record what it makes; see record.c.

@x
get_avail:=p;
@y
ald_tag(p); get_avail:=p;
@z

@x
get_node:=r;
@y
ald_tag(r); get_node:=r;
@z

@x
  link(q):=r; q:=r; p:=link(p);
@y
  ald_copy(r,p);
  link(q):=r; q:=r; p:=link(p);
@z

@x
  begin decr(cur_level);
  @<Clear off top level from |save_stack|@>;
@y
  begin decr(cur_level); ald_level;
  @<Clear off top level from |save_stack|@>;
@z

@x
warning_index:=cur_cs; ref_count:=cur_chr; r:=link(ref_count); n:=0;
@y
ald_call(cur_cs); warning_index:=cur_cs; ref_count:=cur_chr; r:=link(ref_count); n:=0;
@z

@x
        saved_pdf_gone := pdf_gone;
@y
        saved_pdf_gone := pdf_gone; ald_flush;
@z

@x
      output_one_char(c);
      cur_h:=cur_h+char_width(f)(char_info(f)(c));
      goto continue;
@y
      ald_ship("G",p,f,c); output_one_char(c);
      cur_h:=cur_h+char_width(f)(char_info(f)(c));
      goto continue;
@z

@x
whatsit_node: @<Output the whatsit node |p| in |pdf_hlist_out|@>;
@y
whatsit_node: begin ald_ship("W",p,subtype(p),0); @<Output the whatsit node |p| in |pdf_hlist_out|@>; end;
@z

@x
fin_rule: @<(\pdfTeX) Output a rule in an hlist@>;
@y
fin_rule: ald_ship("R",p,0,0); @<(\pdfTeX) Output a rule in an hlist@>;
@z

@x
@ @<(\pdfTeX) Move right or output leaders@>=
begin g:=glue_ptr(p); rule_wd:=width(g)-cur_g;
@y
@ @<(\pdfTeX) Move right or output leaders@>=
begin g:=glue_ptr(p); rule_wd:=width(g)-cur_g;
if width(g)>0 then ald_ship("S",p,0,0);
@z

@x
whatsit_node: @<Output the whatsit node |p| in |pdf_vlist_out|@>;
@y
whatsit_node: begin ald_ship("W",p,subtype(p),0); @<Output the whatsit node |p| in |pdf_vlist_out|@>; end;
@z

@x
fin_rule: @<(\pdfTeX) Output a rule in a vlist, |goto next_p|@>;
@y
fin_rule: ald_ship("R",p,0,0); @<(\pdfTeX) Output a rule in a vlist, |goto next_p|@>;
@z

@x
pdf_begin_stream;
if shipping_page then begin
    @<Adjust transformation matrix for the magnification ratio@>;
@y
pdf_begin_stream; ald_stream(shipping_page,pdf_last_stream);
if shipping_page then begin
    @<Adjust transformation matrix for the magnification ratio@>;
@z

@x
begin mem[lig_trick]:=mem[lig_char(p)]; link(lig_trick):=link(p);
p:=lig_trick; goto reswitch;
@y
begin mem[lig_trick]:=mem[lig_char(p)]; link(lig_trick):=link(p); ald_copy(lig_trick,p);
p:=lig_trick; goto reswitch;
@z

@x
begin save_cs_ptr:=cur_cs; {\.{\\halign} or \.{\\valign}, usually}
@y
begin ald_ev("A",0); save_cs_ptr:=cur_cs; {\.{\\halign} or \.{\\valign}, usually}
@z

@x
begin push_nest; mode:=(-hmode-vmode)-mode;
@y
begin ald_ev("R",0); push_nest; mode:=(-hmode-vmode)-mode;
@z

@x
begin push_nest;
if mode=-hmode then space_factor:=1000
else  begin prev_depth:=pdf_ignored_dimen; normal_paragraph;
@y
begin ald_ev("C",0); push_nest;
if mode=-hmode then space_factor:=1000
else  begin prev_depth:=pdf_ignored_dimen; normal_paragraph;
@z

@x
  begin unsave; new_save_level(align_group);@/
  @<Package an unset box for the current column and record its width@>;
@y
  begin unsave; new_save_level(align_group); ald_ev("c",0);@/
  @<Package an unset box for the current column and record its width@>;
@z

@x
  init_span(p);
  end;
align_state:=1000000;
@y
  init_span(p);
  end
else ald_ev("s",0);
align_state:=1000000;
@z

@x
var p:pointer; {the new unset box}
begin if mode=-hmode then
@y
var p:pointer; {the new unset box}
begin ald_ev("r",0); if mode=-hmode then
@z

@x
begin if cur_group<>align_group then confusion("align1");
@y
begin ald_ev("a",0); if cur_group<>align_group then confusion("align1");
@z

@x
  hyphenate;
  end;
done1: end
@y
  ald_hold(link(ha)); hyphenate; ald_release;
  end;
done1: end
@z

@x
  begin hu[i]:=c; {restore the character in the hyphen position}
@y
  begin hu[i]:=c; ald_soft(minor_tail); {restore the character in the hyphen position}
@z

@x
begin output_active:=true;
incr(dead_cycles);
@y
begin output_active:=true; ald_ev("O",0);
incr(dead_cycles);
@z

@x
end_graf; unsave; output_active:=false; insert_penalties:=0;@/
@y
end_graf; unsave; output_active:=false; insert_penalties:=0; ald_ev("o",0);@/
@z

@x
fast_get_avail(lig_stack); font(lig_stack):=main_f; cur_l:=qi(cur_chr);
@y
fast_get_avail(lig_stack); ald_tag(lig_stack); font(lig_stack):=main_f; cur_l:=qi(cur_chr);
@z

@x
fast_get_avail(lig_stack); font(lig_stack):=main_f;
cur_r:=qi(cur_chr); character(lig_stack):=cur_r;
@y
fast_get_avail(lig_stack); ald_tag(lig_stack); font(lig_stack):=main_f;
cur_r:=qi(cur_chr); character(lig_stack):=cur_r;
@z

@x
if cur_val<256 then define(box_base+cur_val,box_ref,cur_box)
@y
ald_boxed(cur_val);
if cur_val<256 then define(box_base+cur_val,box_ref,cur_box)
@z

@x
copy_code: begin scan_register_num; fetch_box(q); cur_box:=copy_node_list(q);
  end;
@y
copy_code: begin scan_register_num; fetch_box(q); ald_usebox(cur_val,0);
  cur_box:=copy_node_list(q); ald_usebox(cur_val,1);
  end;
@z

@x
begin prev_graf:=0;
if (mode=vmode)or(head<>tail) then
@y
begin prev_graf:=0; ald_ev("P",0);
if (mode=vmode)or(head<>tail) then
@z

@x
begin if mode=hmode then
  begin if head=tail then pop_nest {null paragraphs are ignored}
@y
begin if mode=hmode then
  begin ald_ev("p",0); if head=tail then pop_nest {null paragraphs are ignored}
@z

@x
new_save_level(insert_group); scan_left_brace; normal_paragraph;
push_nest; mode:=-vmode; prev_depth:=pdf_ignored_dimen;
end;

@ @<Cases of |handle...@>=
@y
ald_ev("I",cur_val); new_save_level(insert_group); scan_left_brace; normal_paragraph;
push_nest; mode:=-vmode; prev_depth:=pdf_ignored_dimen;
end;

@ @<Cases of |handle...@>=
@z

@x
  p:=vpack(link(head),natural); pop_nest;
  if saved(0)<255 then
@y
  p:=vpack(link(head),natural); pop_nest; ald_ev("i",0);
  if saved(0)<255 then
@z

@x
    c_node := new_character(cur_font,c);
@y
    c_node := new_character(cur_font,c); ald_soft(c_node);
@z

@x
if n>0 then tail:=q;
decr(save_ptr); return;
@y
if n>0 then tail:=q
else if (pre_break(tail)<>null)and(post_break(tail)=null) then
  begin p:=pre_break(tail);
  if is_char_node(p) then if link(p)=null then
    if (qo(character(p))="-")or(qo(character(p))=hyphen_char[font(p)]) then ald_soft(p);
  end;
decr(save_ptr); return;
@z

@x
begin push_math(math_shift_group); eq_word_define(int_base+cur_fam_code,-1);
if (insert_src_special_every_math) then insert_src_special;
@y
begin ald_ev("M",0); push_math(math_shift_group); eq_word_define(int_base+cur_fam_code,-1);
if (insert_src_special_every_math) then insert_src_special;
@z

@x
begin saved(0):=cur_chr; incr(save_ptr);
@<Go into ordinary math mode@>;
@y
begin ald_ev("Q",0); saved(0):=cur_chr; incr(save_ptr);
@<Go into ordinary math mode@>;
@z

@x
push_math(math_shift_group); mode:=mmode;
@y
ald_ev("D",0); push_math(math_shift_group); mode:=mmode;
@z

@x
m:=mode; l:=false; p:=fin_mlist(null); {this pops the nest}
@y
m:=mode; l:=false; p:=fin_mlist(null); ald_mlist(p,math_font_base,m); {this pops the nest}
@z

@x
  unsave; decr(save_ptr); {now |cur_group=math_shift_group|}
@y
  unsave; decr(save_ptr); ald_ev("m",0); {now |cur_group=math_shift_group|}
@z

@x
  m:=mode; p:=fin_mlist(null);
@y
  m:=mode; p:=fin_mlist(null); ald_mlist(p,math_font_base,m);
@z

@x
space_factor:=1000; unsave;
end

@ \TeX\ gets to the following part of the program when the first `\.\$' ending
@y
space_factor:=1000; unsave; ald_ev("m",0);
end

@ \TeX\ gets to the following part of the program when the first `\.\$' ending
@z

@x
unsave; prev_graf:=prev_graf+3;
@y
unsave; prev_graf:=prev_graf+3; ald_ev("d",0);
@z

@x
  define(p,call+(a mod 4),def_ref);
@y
  define(p,call+(a mod 4),def_ref); ald_ef(p,def_ref);
@z

@x
set_box: begin scan_register_num;
@y
set_box: begin scan_register_num; ald_setbox(cur_val);
@z

@x
begin @<Finish the extensions@>; new_line_char:=-1;
@y
begin ald_end; @<Finish the extensions@>; new_line_char:=-1;
@z

@x
    set_obj_scheduled(pdf_link_objnum(p));
end;
@y
    set_obj_scheduled(pdf_link_objnum(p)); ald_ship("L",p,pdf_link_objnum(p),0);
end;
@z

@x
    pdf_append_list(obj_ptr)(pdf_link_list);
end;
@y
    pdf_append_list(obj_ptr)(pdf_link_list); ald_ship("L",p,obj_ptr,0);
end;
@z

