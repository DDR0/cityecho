/* Rate a property object by how well it matches a search object. */
function rateProperty(prop, search) {
	var weight = 0;
	
	//under rent: -10pts/$100
	//over rent: -10pts/$100
	if(+prop.monthly_rent < search.rentRange.state.selected.min) {
		weight -= (search.rentRange.state.selected.min - +prop.monthly_rent)/10; } 
	if(+prop.monthly_rent > search.rentRange.state.selected.max) {
		weight -= (+prop.monthly_rent - search.rentRange.state.selected.max)/10; } 
	
	return weight;
}